#!/usr/bin/env python3
"""
ekspor_naranusa_fase0.py — Fase 0 migrasi NaraNusa ke Supabase.

Membaca Spreadsheet "NaraNusa — Data Pilot" secara READ-ONLY melalui
Google Sheets API resmi, menulis satu CSV per tab + manifest.json ke
folder lokal.

Batasan keras:
  - Tidak pernah menulis ke Sheet, GAS, atau Supabase.
  - Tidak mencetak, menulis, atau menyimpan nilai kredensial.
  - Hanya memakai scope read-only.

Pemakaian:
  python ekspor_naranusa_fase0.py \
      --spreadsheet-id <ID> \
      --credentials /path/ke/service-account.json \
      --out export-naranusa-fase0

  (bisa juga lewat ENV: NARANUSA_SPREADSHEET_ID, GOOGLE_APPLICATION_CREDENTIALS)
"""

from __future__ import annotations

import argparse
import csv
import datetime as _dt
import hashlib
import io
import json
import os
import re
import sys
from pathlib import Path
from typing import Iterable

from google.auth.transport.requests import Request as _GoogleRequest
from google.oauth2 import service_account
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError


# ---------------------------------------------------------------------------
# Konstanta audit (bukan kredensial). Daftar tab mengikuti header teraudit.
# ---------------------------------------------------------------------------

EXPECTED_TABS = [
    "Akun",
    "Bank_Soal",
    "Riwayat_Jawaban",
    "Progres",
    "Sesi",
    "Wali_Murid",
    "Tandai_Sulit",
    "Audit",
    "Tinjauan",
    "Indeks_Sumber",
    "Latihan_Mode",
]

EXPECTED_HEADERS = {
    "Akun": [
        "username", "peran", "password_hash", "salt", "gagal_beruntun",
        "terkunci_sampai", "dibuat_oleh", "dibuat_pada", "nama_tampilan",
        "karakter",
    ],
    "Bank_Soal": [
        "id", "subjectId", "topicId", "type", "stem", "choices",
        "answerIndex", "explanation", "sourceIds", "sourceLocator",
        "cp_ref", "atp_goal_id", "difficulty", "created_by_role",
        "ai_metadata", "reviewStatus", "learnerAvailability", "version",
        "cluster", "answerText", "alternatives",
    ],
    "Riwayat_Jawaban": ["username", "questionId", "topicId", "benar", "dijawab_pada"],
    "Progres": ["username", "topicId", "percobaan", "benar", "terakhir_pada"],
    "Sesi": ["token", "username", "berlaku_sampai", "dibuat_pada"],
    "Wali_Murid": ["pemegang", "murid", "peran_pemegang", "dibuat_oleh", "dibuat_pada"],
    "Tandai_Sulit": ["murid", "questionId", "topicId", "ditandai_pada"],
    "Audit": ["waktu", "pelaku", "aksi", "rincian"],
    "Tinjauan": ["topicId", "status", "peninjau", "tanggal", "catatan"],
    "Indeks_Sumber": ["id", "judul", "penerbit", "tahun", "url", "evidence", "catatan"],
    "Latihan_Mode": ["mapel", "mode", "topik_id_daftar"],
}

SCOPES = ["https://www.googleapis.com/auth/spreadsheets.readonly"]
READ_CHUNK_ROWS = 1000  # ambil header + data per potong untuk tab besar


# ---------------------------------------------------------------------------
# Nama file aman
# ---------------------------------------------------------------------------

_SAFE_RE = re.compile(r"[^A-Za-z0-9._-]+")


def safe_filename(tab_name: str) -> str:
    """Ubah nama tab jadi nama file aman tanpa menabrak separators/akar."""
    base = _SAFE_RE.sub("_", tab_name).strip("._-") or "tab"
    # Tab kosong-jadi-strip sudah tertangani. Pastikan tidak kosong.
    return f"{base}.csv"


# ---------------------------------------------------------------------------
# Klien Sheets readonly
# ---------------------------------------------------------------------------

def build_sheets_client(credentials_path: str):
    creds = service_account.Credentials.from_service_account_file(
        credentials_path, scopes=SCOPES
    )
    if not creds.valid:
        creds.refresh(_GoogleRequest())
    return build("sheets", "v4", credentials=creds, cache_discovery=False)


# ---------------------------------------------------------------------------
# Pembacaan per tab (paginasi)
# ---------------------------------------------------------------------------

def fetch_tab_rows(sheets, spreadsheet_id: str, tab: str) -> list[list[str]]:
    """
    Ambil semua baris (termasuk header) dari satu tab, dipotong per READ_CHUNK_ROWS.
    Mengembalikan list of list of string. Nilai kosong menjadi "".
    """
    rows: list[list[str]] = []
    start = 0
    while True:
        try:
            resp = (
                sheets.spreadsheets()
                .values()
                .get(
                    spreadsheetId=spreadsheet_id,
                    range=f"'{tab}'!A{start + 1}:ZZ{start + READ_CHUNK_ROWS}",
                    majorDimension="ROWS",
                    valueRenderOption="UNFORMATTED_VALUE",
                    dateTimeRenderOption="ISO_8601",
                )
                .execute()
            )
        except HttpError as exc:
            raise RuntimeError(f"Gagal membaca tab '{tab}' pada baris {start + 1}: {exc}") from exc

        chunk = resp.get("values", []) or []
        if not chunk:
            break
        rows.extend(chunk)
        if len(chunk) < READ_CHUNK_ROWS:
            break
        start += len(chunk)
    return rows


def normalize_row(row: list, width: int) -> list[str]:
    """Lebar konsisten, buang nilai None, ubah non-str jadi str."""
    out = ["" if v is None else str(v) for v in row]
    if len(out) < width:
        out.extend([""] * (width - len(out)))
    return out[:width]


# ---------------------------------------------------------------------------
# Tulis CSV (deterministik) + checksum
# ---------------------------------------------------------------------------

def write_csv_and_hash(path: Path, header: list[str], data_rows: Iterable[list[str]]) -> tuple[int, str]:
    """
    Tulis CSV (UTF-8, LF), kembalikan (jumlah_baris_data, sha256_hex).
    Checksum dihitung atas isi byte CSV terakhir (bisa diulang & sama
    bila data sama).
    """
    buf = io.StringIO(newline="")
    writer = csv.writer(buf, lineterminator="\n", quoting=csv.QUOTE_MINIMAL)
    writer.writerow(header)
    n = 0
    for r in data_rows:
        writer.writerow(r)
        n += 1
    text = buf.getvalue()
    path.write_text(text, encoding="utf-8", newline="")
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
    return n, digest


# ---------------------------------------------------------------------------
# Validasi header
# ---------------------------------------------------------------------------

def validate_header(tab: str, actual: list[str]) -> None:
    expected = EXPECTED_HEADERS[tab]
    if actual != expected:
        raise RuntimeError(
            f"Header tab '{tab}' tidak cocok dengan audit.\n"
            f"  diharapkan: {expected}\n"
            f"  didapat   : {actual}"
        )


# ---------------------------------------------------------------------------
# Program utama
# ---------------------------------------------------------------------------

def run(spreadsheet_id: str, credentials_path: str, out_dir: Path,
        allow_unknown_tabs: bool = False) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)

    sheets = build_sheets_client(credentials_path)

    # Cek tab yang tersedia di spreadsheet (readonly)
    try:
        meta = sheets.spreadsheets().get(
            spreadsheetId=spreadsheet_id,
            fields="sheets(properties(title))",
        ).execute()
    except HttpError as exc:
        raise RuntimeError(f"Gagal mengambil metadata spreadsheet: {exc}") from exc

    actual_titles = [s["properties"]["title"] for s in meta.get("sheets", [])]
    missing = [t for t in EXPECTED_TABS if t not in actual_titles]
    extra = [t for t in actual_titles if t not in EXPECTED_TABS]
    if missing:
        raise RuntimeError(f"Tab wajib hilang dari spreadsheet: {missing}")
    if extra and not allow_unknown_tabs:
        print(f"[INFO] Tab tak terduga (tidak diekspor): {extra}", file=sys.stderr)

    per_file = {}
    total_rows = 0

    for tab in EXPECTED_TABS:
        rows = fetch_tab_rows(sheets, spreadsheet_id, tab)
        if not rows:
            raise RuntimeError(f"Tab '{tab}' kosong (header pun tidak ada).")

        raw_header = [("" if v is None else str(v)) for v in rows[0]]
        validate_header(tab, raw_header)

        width = len(raw_header)
        data_rows = (normalize_row(r, width) for r in rows[1:])
        fname = safe_filename(tab)
        target = out_dir / fname
        n, sha = write_csv_and_hash(target, raw_header, data_rows)
        total_rows += n
        per_file[tab] = {
            "file": fname,
            "header": raw_header,
            "rows": n,
            "sha256": sha,
            "bytes": target.stat().st_size,
        }
        print(f"[OK] {tab:<16} -> {fname} ({n} baris, sha256={sha[:12]}…)")

    manifest = {
        "_catatan": (
            "Manifest ekspor Fase 0 NaraNusa. Dibuat oleh "
            "ekspor_naranusa_fase0.py secara READ-ONLY dari Google Sheets."
        ),
        "spreadsheet_id": spreadsheet_id,
        "exported_at_utc": _dt.datetime.now(_dt.timezone.utc).isoformat(timespec="seconds"),
        "scope": SCOPES[0],
        "tabs": [t for t in EXPECTED_TABS],
        "total_rows": total_rows,
        "files": per_file,
    }

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"[OK] manifest.json ditulis ({total_rows} total baris data)")
    return manifest


def parse_args(argv: list[str]) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Ekspor READ-ONLY Sheet NaraNusa ke CSV/JSON (Fase 0).",
    )
    p.add_argument(
        "--spreadsheet-id",
        default=os.environ.get("NARANUSA_SPREADSHEET_ID"),
        help="ID Spreadsheet (atau ENV NARANUSA_SPREADSHEET_ID).",
    )
    p.add_argument(
        "--credentials",
        default=os.environ.get("GOOGLE_APPLICATION_CREDENTIALS"),
        help="Path file service-account JSON (atau ENV GOOGLE_APPLICATION_CREDENTIALS).",
    )
    p.add_argument(
        "--out",
        default="export-naranusa-fase0",
        help="Folder output (default: export-naranusa-fase0).",
    )
    p.add_argument(
        "--allow-unknown-tabs",
        action="store_true",
        help="Izinkan tab di luar audit hadir (tidak diekspor).",
    )
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv if argv is not None else sys.argv[1:])
    if not args.spreadsheet_id:
        print("ERROR: --spreadsheet-id (atau NARANUSA_SPREADSHEET_ID) wajib.", file=sys.stderr)
        return 2
    if not args.credentials or not Path(args.credentials).is_file():
        print("ERROR: --credentials tidak menunjuk file yang ada.", file=sys.stderr)
        return 2

    try:
        run(
            spreadsheet_id=args.spreadsheet_id,
            credentials_path=args.credentials,
            out_dir=Path(args.out),
            allow_unknown_tabs=args.allow_unknown_tabs,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"GAGAL: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
