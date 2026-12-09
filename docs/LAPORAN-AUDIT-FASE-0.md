# LAPORAN AUDIT — Fase 0 Migrasi NaraNusa ke Supabase

- **Tanggal audit:** 9 Desember 2026, ~21:00 WIB
- **Disusun oleh:** Muse (mission control)
- **Eksekutor:** DeepSeek (`deepseek-chat` / deepseek-flash) — desain 0.4, 0.5, 0.6
- **Audit live 0.1–0.3:** Muse (DeepSeek API tidak bisa menjangkau Sheet/GAS/Supabase)
- **Dispatch:** perintah eksplisit Andri, 9 Des 2026 20:56 WIB
- **Status:** SELESAI — siap review Andri, lalu PR dari branch baru
- **Biaya eksekutor:** 3 panggilan, 13.322 token total (~$0,005). Saldo DeepSeek sebelum dispatch: $5,43.

## 0.1 Skema hash password live — TERVERIFIKASI

Sumber: file deployed `Code-v13.6-latihan-production.work.gs` (8 Des 2026 14:56, file yang ditempel ke produksi untuk Version 24/25).

- `VERSION = '13.6.2-latihan'`, `BCRYPT_ROUNDS = 10`
- **Legacy:** `SHA-256(pepper + ':' + salt + ':' + password)`, hex via `Utilities.computeDigest`
- **Baru:** `bcrypt.hashSync(pepper.slice(0,32) + ':' + password, 10)`; hash diawali `$2`; salt kosong untuk bcrypt
- **Verifikasi:** `$2` → `bcrypt.compareSync(pepper.slice(0,32) + ':' + password, hash)`; selain itu bandingkan hash legacy. Hash bcrypt rusak → tolak (`false`), bukan 500.
- **Migrasi transparan:** hash legacy diganti bcrypt saat login sukses; `salt` jadi `''`
- **Session:** TTL 12 jam (`SESSION_TTL_MS = 12*60*60*1000`); token sesi di-hash `SHA-256(pepper + ':' + token)`
- **Lockout:** `MAX_FAILS = 5`, `LOCK_MINUTES = 15`; reset password mematikan semua sesi
- **Peran:** `murid`, `orang_tua`, `guru`, `pemilik_admin`; pepper di Script Properties, key `NARANUSA_PEPPER` (nilai TIDAK dibaca, TIDAK disalin ke mana pun)

**Koreksi terhadap brief:** brief menulis live = v13.0.0-pilot (`Code-v13.gs`, 2.040 baris). Yang ter-deploy di produksi adalah **13.6.2-latihan**. Fungsi hash di kedua file IDENTIK (diverifikasi per baris via grep — rumus sama, nomor baris bergeser karena perbaikan profil/reset 13.6). Jadi skema hash di brief tetap benar; yang berubah hanya nomor versinya.

**Cara verifikasi versi live:** rantai file deployed (8 Des 14:56) + catatan deploy (produksi Version 25, 8 Des 14:53) + smoke test lolos. Probe langsung ke URL exec GAS dari shell tidak bisa (egress proxy mati saat audit); bukan blocker — tidak ada indikasi kode live berbeda dari file deployed.

## 0.2 Audit Sheet produksi — LENGKAP, SELISIH 0

Sheet: `NaraNusa — Data Pilot` (`1OBfJuLsd0lcEy839er3qsybg_pSOkWq_xFHqQ221LCk`). Semua 11 tab ada, nama persis, header persis (lihat skrip ekspor untuk daftar lengkap). Jumlah baris data (di luar header):

| Tab | Baris data |
|---|---:|
| Akun | 16 |
| Bank_Soal | 3.275 |
| Riwayat_Jawaban | 219 |
| Progres | 29 |
| Sesi | 22 |
| Wali_Murid | 5 |
| Tandai_Sulit | 1 |
| Audit | 278 |
| Tinjauan | 5 |
| Indeks_Sumber | 23 |
| Latihan_Mode | 36 |
| **Total** | **3.909** |

- Bank_Soal per `type`: multiple-choice 1.185, isian 2.090 (= 3.275 ✓)
- Bank_Soal per `subjectId`: PAI 575, IPAS 505, TIK 465, MTK 425, Seni 315, BI 280, PJOK 255, Pancasila 230, BIng 225 (= 3.275 ✓)
- **Selisih vs angka acuan brief: NOL.** Acuan "Bank_Soal 3.276 baris" = 3.275 data + 1 header. Tidak ada tab hilang, tidak ada tab tambahan, tidak ada duplikat `id` yang diperiksa di tahap ini (cek duplikat masuk ETL Fase 2).

## 0.3 Proyek Supabase `dfhstores-sg` — AKTIF, SIAP

- Status: `ACTIVE_HEALTHY`, Postgres 17.11, region ap-southeast-1, dibuat 2026-11-07
- Ukuran DB: **11 MB** (dari kuota 500 MB Free)
- Tabel: hanya `public.profiles` (RLS aktif, 0 baris). Skema `naranusa` BELUM ada ✓
- Keep-alive harian: terakhir sukses **9 Des 2026 12:49 WIB**, berikutnya 10 Des 12:48 WIB
- Paket: tidak terungkap via MCP `get_project`; asumsi **Free** (tidak ada indikasi Pro). Bila ternyata Pro, sebagian risiko auto-pause di draf gugur — verifikasi tagihan di dashboard bila perlu.
- TIDAK ADA tulis ke Supabase di Fase 0. Tidak ada migrasi yang dijalankan.

## 0.4 Skema SQL `naranusa.*` — DRAF, TERVERIFIKASI

File: `supabase/migrations/0001_naranusa_fase0.sql` (13.231 byte)

- 11 tabel (akun, bank_soal, riwayat_jawaban, progres, sesi, wali_murid, tandai_sulit, audit, tinjauan, indeks_sumber, latihan_mode), 8 indeks, 20 statement
- Idempotent (`CREATE ... IF NOT EXISTS`), **tanpa DROP/DELETE/TRUNCATE/GRANT** (diverifikasi setelah buang komentar)
- Cek struktur: tanda kurung dan kutip seimbang, tidak ada statement kosong
- `choices`/`opsi` sebagai `jsonb`; indeks di `topic_id`, `subject_id`, `username`, `murid`, `question_id`, `status`
- Peringatan kunci jawaban (`answer_index`/`answer_text`/`explanation`) sebagai komentar header + per kolom: API nanti HARUS mengecualikan kolom itu sebelum submit
- `akun`: `password_hash` + `salt` + `hash_ver` (penanda versi, tambahan di luar Sheet); `peran` CHECK 4 nilai; `gagal_beruntun` default 0
- SENGAJA TIDAK dibuat: Supabase Auth, Realtime, Edge Functions, Storage, RLS/policy → Fase 1. Tidak ada migrasi data (DDL saja, belum dieksekusi).

## 0.5 Desain tabel langganan + flag manual — DRAF

File: `supabase/migrations/0002_langganan_fase0_DRAFT.sql` (4.865 byte)

- `naranusa.langganan`: PK `(username, app)`; `status` CHECK (aktif/habis/gratis); `mulai_pada`/`habis_pada`; `sumber` CHECK (bayar/manual_admin)
- `naranusa.akses_premium_manual`: PK `(username, app)`; `dibuka_oleh` (admin), `alasan`, `berlaku_sampai` (NULL = tanpa batas sampai dicabut), `aktif`, `dicabut_pada`
- **Aturan cek premium (persis):** premium = (langganan `aktif` DAN `habis_pada` > sekarang) ATAU (akses manual `aktif` DAN `dicabut_pada` kosong DAN (`berlaku_sampai` kosong ATAU > sekarang)). Pengecekan di API/server, BUKAN di frontend.
- Harga Rp50.000/30 hari dicatat sebagai konfigurasi, bukan di-hardcode sebagai satu-satunya harga.
- Riwayat/progres tidak hilang saat langganan habis; hanya fitur berbayar yang terkunci.

**Pertanyaan terbuka untuk Andri (dari eksekutor):**
1. Di mana konfigurasi harga disimpan — tabel konfigurasi di skema `naranusa`, atau di luar DB?
2. Kalau user punya langganan aktif DAN akses manual aktif sekaligus, mana yang diprioritaskan saat langganan habis?
3. Apakah admin boleh membuka akses manual untuk dirinya sendiri, atau harus admin lain?
4. Saat langganan diperpanjang, apakah `mulai_pada`/`habis_pada` dihitung dari tanggal habis lama (sambung) atau dari tanggal bayar baru?
5. Apakah perlu riwayat/audit terpisah untuk setiap buka/cabut akses manual?

## 0.6 Skrip ekspor Sheet → CSV/JSON — SIAP, TERUJI SINTAKS

File: `tools/ekspor_naranusa_fase0.py` (11.245 byte)

- Python satu file, dependensi resmi Google Sheets API saja (`google-api-python-client`, `google-auth`)
- Read-only (`spreadsheets.readonly`), kredensial via argumen/ENV, tidak di-hardcode, tidak dicetak ke log
- Satu CSV per tab + `manifest.json` (jumlah baris + SHA-256 per file + waktu ekspor)
- Validasi header tiap tab terhadap hasil audit 0.2; berhenti bila header tidak cocok atau tab wajib hilang
- `python3 -m py_compile`: **OK**
- Contoh `manifest.json` memakai angka baris audit asli (total 3.909); checksum ditandai contoh, diisi saat jalan nyata
- Cara jalan: `NARANUSA_SPREADSHEET_ID=... GOOGLE_APPLICATION_CREDENTIALS=/jalur/ke/service-account.json python ekspor_naranusa_fase0.py --out export-naranusa-fase0`
- Catatan: skrip butuh service-account yang dibagikan ke Sheet (Viewer). Belum dijalankan terhadap produksi di Fase 0 — jalan uji pertama masuk Fase 1/2.

## Keputusan §6 brief — status

1. Pepper & JWT di env Vercel: **YA** (dikunci di 17 keputusan pop-up 9 Des). Fase 0 tidak memindahkan pepper.
2. Frontend tetap di GitHub Pages dulu: **YA** (dikunci). Fase 0 tidak mengubah URL/hosting.
3. Jadwal cutover NaraNusa: **TERBUKA** — ditentukan di gate Fase 2, di luar jam belajar iko.
4. Ruang Belajar: **DIPARKIR** sampai ASAS selesai (11 Des). Bukan bagian Fase 0.
5. Batas arsip riwayat jawaban: prinsip saja, belum mendesak.

## Go / No-go Fase 1 (bangun API)

**GO — dengan catatan:**
- Semua deliverable 0.1–0.6 lolos; selisih data 0; skema hash dapat direproduksi; Supabase aktif.
- Tanggal cutover tetap diputuskan di gate Fase 2 (bukan blocker Fase 1).
- 5 pertanyaan langganan di 0.5 dijawab Andri sebelum SaaS v1 aktif (Fase 5); Q2–Q4 memengaruhi semantik aktivasi, bukan bangun API Fase 1.

## File deliverable

- `supabase/migrations/0001_naranusa_fase0.sql` — skema inti (DRAFT, belum dieksekusi)
- `supabase/migrations/0002_langganan_fase0_DRAFT.sql` — tabel langganan + flag manual (DRAFT)
- `tools/ekspor_naranusa_fase0.py` — skrip ekspor read-only
- `docs/LAPORAN-AUDIT-FASE-0.md` — laporan ini (salinan di `~/workspace/goals/naranusa-kelas-4-learning-app/files/`)
- Jejak dispatch (prompt + balasan mentah + token): `~/workspace/goals/naranusa-kelas-4-learning-app/hidden_files/fase0-dispatch/`
