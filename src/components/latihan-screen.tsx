"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, Lock, X } from "lucide-react";
import AppShell, { useSessionUser } from "@/components/app-shell";
import {
  ApiError,
  gasAction,
  LatihanBab,
  LatihanCekHasil,
  LatihanMode,
  LatihanPaket,
  LatihanTopik,
  readGasStagingFromUrl,
  TkaPackage,
  TkaQuestion,
  TkaHasilItem,
} from "@/lib/api";
import {
  bangunPayloadJawaban,
  deteksiKategori,
  jawabanSudah,
  QuestionBody,
} from "@/components/tka-screen";
import type { Jawaban } from "@/components/tka-screen";
import { readSessionToken } from "@/lib/session";
import "@/components/student-alignment.css";
import "@/components/mockup.css";
import "@/components/tka.css";
import "@/components/latihan.css";

type Fase = "pilih" | "mengerjakan" | "hasil";
type TampilanHasil = "ringkasan" | "bahas";
type LangkahPilih = "mode" | "bab" | "jumlah";
type ModePilih = "perbab" | "ujian";
type JumlahSoal = 10 | 15 | 20;

// Konfigurasi satu sesi latihan, dipakai untuk mulai & ulangi.
type Konfigurasi = {
  mode: string;
  bab: string[];
  jumlah: JumlahSoal;
  label: string;
  multiBab: boolean;
};

function hurufKeIndeks(huruf: string): number {
  return huruf.trim().toUpperCase().charCodeAt(0) - 65;
}

function parseKunciHuruf(kunci: string): number[] {
  return kunci
    .split(",")
    .map((s) => hurufKeIndeks(s))
    .filter((i) => i >= 0 && i < 26);
}

function parseKunciKategori(kunci: string): string[] {
  return kunci.split(",").map((s) => s.trim());
}

function labelDariBab(bab: string[]): string {
  if (bab.length === 0) return "Latihan";
  if (bab.length === 1) return bab[0];
  return `${bab[0]} +${bab.length - 1} bab lain`;
}

// Timer count-up selama mengerjakan (feedback ditunda, D-3).
function formatTimer(detik: number): string {
  const mm = Math.floor(detik / 60);
  const ss = detik % 60;
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

function formatDurasi(detik: number | null | undefined): string {
  if (detik === null || detik === undefined || detik < 0) return "—";
  if (detik < 60) return `${Math.round(detik)} dtk`;
  const mnt = Math.floor(detik / 60);
  const sisa = Math.round(detik % 60);
  return `${mnt} mnt ${sisa} dtk`;
}

type MapelK6 = "mtk" | "bi" | "ipas" | "pp" | "inggris" | "pai" | "pjok";

export default function LatihanScreen({ mapel = "mtk" }: { mapel?: MapelK6 }) {
  return <AppShell audience="student" title="Latihan biasa"><LatihanContent mapel={mapel} /></AppShell>;
}

function LatihanContent({ mapel }: { mapel: MapelK6 }) {
  const MAPEL_LABEL =
    mapel === "bi" ? "Bahasa Indonesia" :
    mapel === "ipas" ? "IPAS" :
    mapel === "pp" ? "Pendidikan Pancasila" :
    mapel === "inggris" ? "Bahasa Inggris" :
    mapel === "pai" ? "Pendidikan Agama Islam" :
    mapel === "pjok" ? "PJOK" :
    "Matematika";
  const user = useSessionUser();
  const [fase, setFase] = useState<Fase>("pilih");
  const [topik, setTopik] = useState<LatihanTopik | null>(null);
  const [paket, setPaket] = useState<LatihanPaket | null>(null);
  const [jawaban, setJawaban] = useState<Jawaban>({});
  const [aktif, setAktif] = useState(0);
  const [hasil, setHasil] = useState<LatihanCekHasil | null>(null);
  const [tampilanHasil, setTampilanHasil] = useState<TampilanHasil>("ringkasan");
  const [bahasId, setBahasId] = useState<string | null>(null);
  const [busyTopik, setBusyTopik] = useState(false);
  const [busyPaket, setBusyPaket] = useState(false);
  const [busyKirim, setBusyKirim] = useState(false);
  const [error, setError] = useState("");
  const [networkError, setNetworkError] = useState(false);

  // Waktu (feedback ditunda): mulai paket + stempel per soal.
  // dilihatPada = saat soal pertama kali tampil; disimpanPada = saat jawaban
  // terakhir diubah (jawaban K6 hanya tersimpan lokal sampai kumpul).
  const [mulaiAt, setMulaiAt] = useState<number | null>(null);
  const [dilihatPada, setDilihatPada] = useState<Record<string, number>>({});
  const [disimpanPada, setDisimpanPada] = useState<Record<string, number>>({});
  const [elapsedDetik, setElapsedDetik] = useState(0);

  // Langkah pemilihan (fase pilih).
  const [langkah, setLangkah] = useState<LangkahPilih>("mode");
  const [modePilih, setModePilih] = useState<ModePilih>("perbab");
  const [bukuAktif, setBukuAktif] = useState<string>("");
  const [presetAktif, setPresetAktif] = useState<{ mode: string; judul: string; bab: string[]; jumlah: number } | null>(null);
  const [babTerpilih, setBabTerpilih] = useState<string[]>([]);
  const [konfigurasi, setKonfigurasi] = useState<Konfigurasi | null>(null);

  // Status langganan K6 — hanya untuk tampilan kunci/trial; server tetap penegak.
  const [statusK6, setStatusK6] = useState<{
    jenjang: string;
    status: string;
    premium: boolean;
    trial_tersisa_hari?: number;
  } | null>(null);
  const [lockMsg, setLockMsg] = useState("");
  const [switchFitur, setSwitchFitur] = useState<{
    custom: boolean;
    uts: boolean;
    uas: boolean;
    tka: boolean;
  }>({ custom: false, uts: false, uas: false, tka: false });

  function switchUntukPreset(mode: string): boolean {
    return mode.startsWith("uts-") ? switchFitur.uts : switchFitur.uas;
  }

  const terkunciPremium = !!statusK6 && !statusK6.premium && statusK6.status === "habis";
  const trialTersedia = !!statusK6 && !statusK6.premium && statusK6.status === "gratis";
  const pilihanBerbayar = !!presetAktif || babTerpilih.length > 1;
  const switchUjian = switchFitur.uts || switchFitur.uas;
  const fiturPilihanAktif = presetAktif
    ? switchUntukPreset(presetAktif.mode)
    : babTerpilih.length > 1
      ? switchFitur.custom
      : false;
  const jumlahTerkunci = terkunciPremium && pilihanBerbayar && fiturPilihanAktif;
  const kunciCampurBab = terkunciPremium && babTerpilih.length > 1 && switchFitur.custom;
  const terkunciUjian = terkunciPremium && switchUjian;
  const PESAN_KUNCI = "Fitur ini berbayar. Minta wali untuk berlangganan, ya.";
  const PESAN_KUNCI_CAMPUR = "Latihan campur lebih dari satu bab adalah fitur berbayar. Pilih satu bab untuk latihan gratis, atau minta wali berlangganan.";

  // Pesan kunci dikosongkan saat langkah/mode/bab berubah.
  useEffect(() => {
    setLockMsg("");
  }, [langkah, modePilih, babTerpilih]);

  useEffect(() => {
    readGasStagingFromUrl();
    void muatTopik();
    void muatStatusLangganan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stimuliById = useMemo(() => {
    const map = new Map<string, string>();
    paket?.stimuli.forEach((s) => map.set(s.id, s.isi));
    return map;
  }, [paket]);

  const pertanyaanAktif = paket ? paket.questions[aktif] : null;
  const totalSoal = paket?.totalSoal ?? 0;
  const jumlahDijawab = paket
    ? paket.questions.reduce((acc, q) => acc + (jawabanSudah(q, jawaban) ? 1 : 0), 0)
    : 0;

  // Timer count-up selama fase mengerjakan.
  useEffect(() => {
    if (fase !== "mengerjakan" || mulaiAt === null) return;
    const tick = () => setElapsedDetik(Math.max(0, Math.floor((Date.now() - mulaiAt) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [fase, mulaiAt]);

  // Catat dilihatPada saat soal aktif pertama kali tampil.
  useEffect(() => {
    if (fase !== "mengerjakan" || !pertanyaanAktif) return;
    setDilihatPada((prev) => {
      if (prev[pertanyaanAktif.id] !== undefined) return prev;
      return { ...prev, [pertanyaanAktif.id]: Date.now() };
    });
  }, [fase, pertanyaanAktif]);

  // Daftar buku + bab tersedia (kosong bila topik belum termuat).
  const daftarBuku = useMemo(() => topik?.buku ?? [], [topik]);
  const daftarBab = useMemo(() => topik?.bab ?? [], [topik]);
  const daftarMode = useMemo(() => topik?.mode ?? [], [topik]);

  // Bila buku aktif kosong dan hanya ada 1 buku, pilih otomatis.
  useEffect(() => {
    if (!topik) return;
    if (bukuAktif !== "" && daftarBuku.some((b) => b.sumber_id === bukuAktif)) return;
    if (daftarBuku.length > 0) setBukuAktif(daftarBuku[0].sumber_id);
  }, [topik, bukuAktif, daftarBuku]);

  const babBukuAktif: LatihanBab[] = useMemo(() => {
    if (bukuAktif === "") return daftarBab;
    const cocok = daftarBab.filter((b) => b.sumber_id === bukuAktif);
    return cocok.length > 0 ? cocok : daftarBab;
  }, [daftarBab, bukuAktif]);

  // Setiap preset dipetakan ke sumber_id bukunya; bisa jadi lebih dari satu
  // preset per id (satu per buku). Buku sebuah preset dikenali dari bab-babnya;
  // di sini kita cari mode yang semua bab-nya ada di buku aktif.
  const presetBukuAktif = useMemo(() => {
    const babBuku = new Set(babBukuAktif.map((b) => b.bab));
    return daftarMode.filter((m) => m.bab.some((judul) => babBuku.has(judul)));
  }, [daftarMode, babBukuAktif]);

  async function muatTopik() {
    if (busyTopik) return;
    const token = readSessionToken();
    if (!token) {
      setError("Sesi belajar tidak ditemukan. Masuk kembali, ya.");
      return;
    }
    setBusyTopik(true);
    setError("");
    setNetworkError(false);
    try {
      const response = await gasAction<LatihanTopik>("latihan.getTopik", { token, mapel });
      setTopik(response);
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "NETWORK") {
        setNetworkError(true);
        setError("Latihan butuh internet. Periksa internet, lalu coba lagi.");
      } else {
        setError(reason instanceof Error ? reason.message : "Belum bisa memuat daftar latihan. Coba lagi.");
      }
    } finally {
      setBusyTopik(false);
    }
  }

  async function muatStatusLangganan() {
    const token = readSessionToken();
    if (!token) return;
    try {
      const response = await gasAction<{
        ok: boolean;
        username?: string;
        langganan: Array<{
          jenjang: string;
          status: string;
          premium: boolean;
          trial_tersisa_hari?: number;
        }>;
        switch?: {
          custom?: boolean;
          uts?: boolean;
          uas?: boolean;
          tka?: boolean;
        };
      }>("langganan.status", { token });
      const k6 = (response?.langganan ?? []).find((s) => s.jenjang === "K6") ?? null;
      setStatusK6(k6 ? {
        jenjang: k6.jenjang,
        status: k6.status,
        premium: k6.premium,
        trial_tersisa_hari: k6.trial_tersisa_hari,
      } : null);
      setSwitchFitur({
        custom: !!response?.switch?.custom,
        uts: !!response?.switch?.uts,
        uas: !!response?.switch?.uas,
        tka: !!response?.switch?.tka,
      });
    } catch {
      // Abaikan: kalau status gagal dimuat, server tetap penegak aturan.
      setSwitchFitur({ custom: false, uts: false, uas: false, tka: false });
    }
  }

  async function mulaiLatihan(konfig: Konfigurasi) {
    if (busyPaket) return;
    const token = readSessionToken();
    if (!token) {
      setError("Sesi belajar tidak ditemukan. Masuk kembali, ya.");
      return;
    }
    setBusyPaket(true);
    setError("");
    setNetworkError(false);
    try {
      const response = await gasAction<LatihanPaket>("latihan.getPaket", {
        token,
        mapel,
        mode: konfig.mode,
        bab: konfig.bab,
        jumlah: konfig.jumlah,
      });
      setPaket(response);
      setJawaban({});
      setAktif(0);
      setHasil(null);
      setTampilanHasil("ringkasan");
      setBahasId(null);
      setKonfigurasi(konfig);
      setMulaiAt(Date.now());
      setDilihatPada({});
      setDisimpanPada({});
      setElapsedDetik(0);
      setFase("mengerjakan");
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "PREMIUM_REQUIRED") {
        const pesanServer = (reason as { message?: string }).message;
        setLockMsg(pesanServer || PESAN_KUNCI);
        setFase("pilih");
      } else if (reason instanceof ApiError && reason.code === "NETWORK") {
        setNetworkError(true);
        setError("Latihan butuh internet. Periksa internet, lalu coba lagi.");
      } else {
        setError(reason instanceof Error ? reason.message : "Belum bisa memuat soal latihan. Coba lagi.");
      }
    } finally {
      setBusyPaket(false);
    }
  }

  async function kirimJawaban(otomatis = false) {
    if (!paket || busyKirim) return;
    const token = readSessionToken();
    if (!token) {
      setError("Sesi belajar tidak ditemukan. Masuk kembali, ya.");
      return;
    }
    if (!otomatis) {
      const belum = paket.questions.length - jumlahDijawab;
      const pesan = belum > 0
        ? `Kumpulkan sekarang? Masih ada ${belum} soal yang belum dijawab dan akan dihitung salah.`
        : "Kumpulkan sekarang? Jawaban tidak bisa diubah lagi.";
      if (!window.confirm(pesan)) return;
    }
    setBusyKirim(true);
    setError("");
    setNetworkError(false);
    try {
      // Waktu per soal = terakhir diubah minus pertama tampil (durasi, detik).
      const waktu: Record<string, number> = {};
      for (const q of paket.questions) {
        if (!jawabanSudah(q, jawaban)) continue;
        const d = dilihatPada[q.id];
        const s = disimpanPada[q.id];
        if (d !== undefined && s !== undefined) {
          waktu[q.id] = Math.max(0, Math.round((s - d) / 1000));
        }
      }
      const durasiDetik = mulaiAt !== null
        ? Math.max(0, Math.round((Date.now() - mulaiAt) / 1000))
        : 0;
      const response = await gasAction<LatihanCekHasil>("latihan.submit", {
        token,
        attemptId: paket.attemptId,
        // LatihanQuestion = TkaQuestion + bab/subbab; bangunPayloadJawaban
        // hanya membaca id/tipe_soal/opsi — teruskan sebagai TkaQuestion[].
        jawaban: bangunPayloadJawaban({ questions: paket.questions as TkaQuestion[] } as TkaPackage, jawaban),
        waktu,
        durasiDetik,
      });
      setHasil(response);
      setTampilanHasil("ringkasan");
      setBahasId(null);
      setFase("hasil");
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "NETWORK") {
        setNetworkError(true);
        setError("Latihan butuh internet. Periksa internet, lalu coba lagi.");
      } else {
        setError(reason instanceof Error ? reason.message : "Jawaban belum terkirim. Coba lagi.");
      }
    } finally {
      setBusyKirim(false);
    }
  }

  function catatDisimpan(qId: string) {
    setDisimpanPada((prev) => ({ ...prev, [qId]: Date.now() }));
  }

  function pilihPg(qId: string, index: number) {
    setJawaban((prev) => ({ ...prev, [qId]: index }));
    catatDisimpan(qId);
  }

  function toggleMcma(qId: string, index: number) {
    setJawaban((prev) => {
      const current = Array.isArray(prev[qId]) ? (prev[qId] as number[]) : [];
      const next = current.includes(index)
        ? current.filter((v) => v !== index)
        : [...current, index].sort((a, b) => a - b);
      return { ...prev, [qId]: next };
    });
    catatDisimpan(qId);
  }

  function setKategori(qId: string, baris: number, nilai: string) {
    setJawaban((prev) => {
      const current = Array.isArray(prev[qId]) ? ([...(prev[qId] as string[])] as string[]) : ["", "", ""];
      while (current.length < 3) current.push("");
      current[baris] = nilai;
      return { ...prev, [qId]: current };
    });
    catatDisimpan(qId);
  }

  function setIsian(qId: string, teks: string) {
    setJawaban((prev) => ({ ...prev, [qId]: teks }));
    catatDisimpan(qId);
  }

  function kembaliKePilih() {
    setPaket(null);
    setJawaban({});
    setAktif(0);
    setHasil(null);
    setTampilanHasil("ringkasan");
    setBahasId(null);
    setError("");
    setNetworkError(false);
    setKonfigurasi(null);
    setMulaiAt(null);
    setDilihatPada({});
    setDisimpanPada({});
    setElapsedDetik(0);
    setLangkah("mode");
    setModePilih("perbab");
    setPresetAktif(null);
    setBabTerpilih([]);
    setFase("pilih");
  }

  function ulangiLatihan() {
    if (!konfigurasi) return;
    void mulaiLatihan(konfigurasi);
  }

  // Pindah ke langkah pemilihan bab (per bab) atau langsung ke jumlah (preset).
  function bukaPerBab() {
    setModePilih("perbab");
    setPresetAktif(null);
    setBabTerpilih([]);
    setLangkah("bab");
  }

  function bukaPreset(preset: { mode: string; judul: string; bab: string[]; jumlah: number }) {
    if (preset.jumlah === 0) return;
    setModePilih("ujian");
    setPresetAktif(preset);
    setBabTerpilih(preset.bab);
    setLangkah("jumlah");
  }

  function toggleBab(judul: string) {
    setBabTerpilih((prev) => prev.includes(judul) ? prev.filter((b) => b !== judul) : [...prev, judul]);
  }

  // Pool soal untuk konfigurasi terpilih (dipakai peringatan cap).
  function poolUntuk(bab: string[], mode: string): number {
    if (mode !== "perbab") {
      // Preset aktif membawa jumlah pool-nya sendiri; tanpa preset aktif
      // pool tidak bisa ditentukan (id preset duplikat antar buku).
      return presetAktif?.jumlah ?? 0;
    }
    let total = 0;
    for (const judul of bab) {
      const entri = daftarBab.find((b) => b.bab === judul);
      if (entri) total += entri.jumlah;
    }
    return total;
  }

  function konfirmasiJumlah(jumlah: JumlahSoal) {
    if (modePilih === "ujian" && presetAktif) {
      const konfig: Konfigurasi = {
        mode: presetAktif.mode,
        bab: presetAktif.bab,
        jumlah,
        label: presetAktif.judul,
        multiBab: presetAktif.bab.length > 1,
      };
      void mulaiLatihan(konfig);
      return;
    }
    if (babTerpilih.length === 0) return;
    const konfig: Konfigurasi = {
      mode: "perbab",
      bab: babTerpilih,
      jumlah,
      label: labelDariBab(babTerpilih),
      multiBab: babTerpilih.length > 1,
    };
    void mulaiLatihan(konfig);
  }

  const displayName = user?.nama_tampilan?.trim() || user?.username || "Teman";

  // Kartu error jaringan (dipakai fase pilih + mengerjakan).
  const kartuInternet = (
    <div className="message-card">
      <p>Latihan butuh internet. Periksa internet, lalu coba lagi.</p>
      <button
        type="button"
        className="button primary"
        disabled={busyTopik}
        onClick={() => { setNetworkError(false); void muatTopik(); }}
      >
        Coba lagi
      </button>
    </div>
  );

  // Fase PILIH ------------------------------------------------------------
  if (fase === "pilih") {
    // Header kecil dengan tombol kembali antar langkah.
    const headerLangkah = <div className="content-toolbar">
      <button
        type="button"
        className="back-link"
        onClick={() => {
          if (langkah === "jumlah") {
            if (modePilih === "ujian") { setLangkah("mode"); setPresetAktif(null); setBabTerpilih([]); }
            else setLangkah("bab");
          } else if (langkah === "bab") {
            setLangkah("mode");
          }
        }}
      ><X size={18} /> {langkah === "mode" ? "Tutup" : "Kembali"}</button>
      <span className="pill-label">{langkah === "mode" ? "Latihan biasa" : `Latihan — ${MAPEL_LABEL}`}</span>
    </div>;

    return <div className="student-alignment tka-screen latihan-screen">
      {langkah === "mode"
        ? <div className="content-toolbar">
            <Link href="/" className="back-link"><X size={18} /> Tutup</Link>
            <span className="pill-label">Latihan biasa</span>
          </div>
        : headerLangkah}

      <section className="quiz-card tka-start-card">
        <h2 className="tka-title">Latihan — {MAPEL_LABEL}</h2>

        {networkError && kartuInternet}
        {error && !networkError && <div className="notice" role="alert">{error}</div>}
        {lockMsg && <div className="notice" role="status">{lockMsg}</div>}
        {busyTopik && !topik && <p className="tka-empty">Memuat daftar latihan…</p>}

        {topik && (
          <p className="latihan-pilih-desc">
            {langkah === "mode" && "Pilih mode latihan dulu. Mau latihan per bab atau ujian? Kerjakan dulu sampai selesai, setelah dapat skor baru bisa bahas soal satu per satu."}
            {langkah === "bab" && "Pilih bab yang mau dilatih. Kamu bebas memilih lebih dari satu bab."}
            {langkah === "jumlah" && "Pilih jumlah soal. Latihan akan berhenti kalau soal habis."}
          </p>
        )}

        {!busyTopik && topik && daftarBab.length === 0 && <p className="tka-empty">Belum ada soal latihan.</p>}

        {/* Pemilih buku: hanya bila ada >1 buku; pilih buku dulu, baru mode/bab (D2). */}
        {topik && daftarBuku.length > 1 && (langkah === "mode" || langkah === "bab") && <div className="latihan-topik-bab">
          <h3 className="latihan-topik-judul">Buku</h3>
          <div className="latihan-topik-list">
            {daftarBuku.map((buku) => <button
              key={buku.sumber_id}
              type="button"
              className="latihan-topik-btn"
              aria-pressed={bukuAktif === buku.sumber_id}
              onClick={() => { setBukuAktif(buku.sumber_id); setBabTerpilih([]); setPresetAktif(null); }}
            >
              <span>{buku.judul}</span>
              {bukuAktif === buku.sumber_id && <Check size={18} aria-hidden="true" />}
            </button>)}
          </div>
        </div>}

        {/* LANGKAH 1 — pilih mode. */}
        {topik && langkah === "mode" && <div className="latihan-topik-list" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="latihan-topik-btn"
            disabled={busyPaket}
            onClick={bukaPerBab}
          >
            <span>Latihan per bab<small style={{ display: "block", fontWeight: 400, color: "var(--color-text-muted, #6b7280)" }}>Pilih bab sendiri, bisa lebih dari satu.</small></span>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="latihan-topik-btn"
            disabled={busyPaket}
            aria-disabled={terkunciUjian || undefined}
            style={terkunciUjian ? { opacity: 0.55, filter: "grayscale(1)" } : undefined}
            onClick={() => {
              if (terkunciUjian) { setLockMsg(PESAN_KUNCI); return; }
              setModePilih("ujian");
            }}
            aria-pressed={modePilih === "ujian"}
          >
            <span>Latihan ujian{trialTersedia && switchUjian && <small style={{ display: "block", fontWeight: 600, color: "var(--color-text-muted, #6b7280)" }}>Trial 7 hari</small>}<small style={{ display: "block", fontWeight: 400, color: "var(--color-text-muted, #6b7280)" }}>Latihan seperti UTS/UAS dengan bab yang sudah ditentukan.</small></span>
            {terkunciUjian ? <Lock size={18} aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
          </button>
        </div>}

        {/* LANGKAH 2 — per bab: pilih bab bercentang. */}
        {topik && langkah === "bab" && <div>
          {babBukuAktif.length === 0 && <p className="tka-empty">Belum ada soal latihan.</p>}
          {babBukuAktif.map((entri) => <div key={`${entri.sumber_id}::${entri.bab}`} className="latihan-topik-bab">
            <button
              type="button"
              className="latihan-topik-btn"
              aria-pressed={babTerpilih.includes(entri.bab)}
              onClick={() => toggleBab(entri.bab)}
            >
              <span className="tka-check-box" aria-hidden="true">{babTerpilih.includes(entri.bab) ? <Check size={14} /> : null}</span>
              <span>{entri.bab}</span>
              <span className="latihan-topik-jumlah">{entri.jumlah} soal</span>
            </button>
          </div>)}
          <div className="tka-nav-row" style={{ marginTop: 16 }}>
            <button type="button" className="button secondary" onClick={() => setLangkah("mode")}>Kembali</button>
            <button
              type="button"
              className="button primary"
              disabled={busyPaket || babTerpilih.length === 0}
              aria-disabled={kunciCampurBab || undefined}
              style={kunciCampurBab ? { opacity: 0.55, filter: "grayscale(1)" } : undefined}
              onClick={() => {
                if (kunciCampurBab) { setLockMsg(PESAN_KUNCI_CAMPUR); return; }
                setLangkah("jumlah");
              }}
            >Lanjut {kunciCampurBab ? <Lock size={18} /> : <ArrowRight size={18} />}</button>
          </div>
        </div>}

        {/* LANGKAH 2/b — ujian: pilih preset (bab tampil sebagai teks). */}
        {topik && langkah === "mode" && modePilih === "ujian" && <div>
          <h3 className="latihan-topik-judul">Pilih ujian</h3>
          {presetBukuAktif.length === 0 && <p className="tka-empty">Belum ada ujian untuk buku ini.</p>}
          {presetBukuAktif.map((mode: LatihanMode) => {
            const terkunci = mode.jumlah === 0;
            const terkunciPaket = terkunciPremium && !terkunci && switchUntukPreset(mode.id);
            return <div key={`${mode.id}::${mode.bab.join("|")}`} className="latihan-topik-bab">
              <button
                type="button"
                className="latihan-topik-btn"
                disabled={busyPaket || terkunci}
                aria-disabled={terkunci || terkunciPaket}
                style={terkunciPaket ? { opacity: 0.55, filter: "grayscale(1)" } : undefined}
                onClick={() => {
                  if (terkunciPaket) { setLockMsg(PESAN_KUNCI); return; }
                  bukaPreset({ mode: mode.id, judul: mode.label, bab: mode.bab, jumlah: mode.jumlah });
                }}
              >
                <span>
                  {mode.label}
                  <small style={{ display: "block", fontWeight: 400, color: "var(--color-text-muted, #6b7280)" }}>
                    {mode.bab.join(" · ")}
                  </small>
                  <small style={{ display: "block", fontWeight: 600, color: "var(--color-text-muted, #6b7280)" }}>
                    {terkunci ? "Belum ada soal — segera hadir" : `${mode.jumlah} soal`}
                  </small>
                </span>
                {terkunciPaket ? <Lock size={18} aria-hidden="true" /> : (!terkunci && <ArrowRight size={18} aria-hidden="true" />)}
              </button>
            </div>;
          })}
          <div className="tka-nav-row" style={{ marginTop: 16 }}>
            <button type="button" className="button secondary" onClick={() => setModePilih("perbab")}>Kembali</button>
          </div>
        </div>}

        {/* LANGKAH 3 — jumlah soal. */}
        {topik && langkah === "jumlah" && <div>
          {presetAktif && <div className="latihan-topik-bab">
            <h3 className="latihan-topik-judul">{presetAktif.judul}</h3>
            <p className="latihan-pilih-desc">{presetAktif.bab.join(" · ")}</p>
          </div>}
          {!presetAktif && <div className="latihan-topik-bab">
            <h3 className="latihan-topik-judul">Bab terpilih</h3>
            <p className="latihan-pilih-desc">{babTerpilih.join(" · ")}</p>
          </div>}

          {(() => {
            const pool = poolUntuk(babTerpilih, presetAktif ? presetAktif.mode : "perbab");
            return <div className="latihan-topik-list">
              {([10, 15, 20] as JumlahSoal[]).map((jumlah) => {
                const kurang = pool > 0 && pool < jumlah;
                return <button
                  key={jumlah}
                  type="button"
                  className="latihan-topik-btn"
                  disabled={busyPaket}
                  aria-disabled={jumlahTerkunci || undefined}
                  style={jumlahTerkunci ? { opacity: 0.55, filter: "grayscale(1)" } : undefined}
                  onClick={() => {
                    if (jumlahTerkunci) {
                      setLockMsg(!presetAktif && babTerpilih.length > 1 ? PESAN_KUNCI_CAMPUR : PESAN_KUNCI);
                      return;
                    }
                    konfirmasiJumlah(jumlah);
                  }}
                >
                  <span>
                    {jumlah} soal
                    {kurang && <small style={{ display: "block", fontWeight: 400, color: "var(--color-text-muted, #6b7280)" }}>
                      Soal yang ada {pool} — semuanya dikasih ya
                    </small>}
                  </span>
                  {jumlahTerkunci ? <Lock size={18} aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
                </button>;
              })}
            </div>;
          })()}

          {(() => {
            const pool = poolUntuk(babTerpilih, presetAktif ? presetAktif.mode : "perbab");
            if (pool === 0) return <div className="notice" role="alert">Belum ada soal untuk pilihan ini.</div>;
            return null;
          })()}

          <div className="tka-nav-row" style={{ marginTop: 16 }}>
            <button type="button" className="button secondary" disabled={busyPaket} onClick={() => {
              if (presetAktif) setLangkah("mode");
              else setLangkah("bab");
            }}>Kembali</button>
          </div>
        </div>}

        {busyPaket && <p className="tka-empty">Menyiapkan soal…</p>}
      </section>
    </div>;
  }

  // Fase MENGERJAKAN ------------------------------------------------------
  if (fase === "mengerjakan" && paket && pertanyaanAktif) {
    const progres = totalSoal > 0 ? (jumlahDijawab / totalSoal) * 100 : 0;
    const labelMengerjakan = konfigurasi?.label ?? labelDariBab(paket.bab);

    if (networkError) {
      return <div className="student-alignment tka-screen latihan-screen">
        <div className="content-toolbar">
          <Link href="/" className="back-link"><X size={18} /> Tutup</Link>
          <span className="pill-label">Latihan biasa</span>
        </div>
        <div className="message-card">
          <p>Latihan butuh internet. Periksa internet, lalu coba lagi.</p>
          <button type="button" className="button primary" disabled={busyKirim} onClick={() => { setNetworkError(false); void kirimJawaban(true); }}>Coba lagi</button>
        </div>
      </div>;
    }

    return <div className="student-alignment tka-screen latihan-screen">
      <div className="content-toolbar">
        <button type="button" className="back-link" onClick={() => {
          if (window.confirm("Keluar dari latihan? Jawaban yang belum dikumpulkan akan hilang.")) kembaliKePilih();
        }}><X size={18} /> Keluar</button>
        <span className="pill-label">Latihan — {labelMengerjakan}</span>
      </div>

      <div className="tka-header">
        <div className="question-counter">Soal {aktif + 1} / {totalSoal} · Terjawab {jumlahDijawab} · {formatTimer(elapsedDetik)}</div>
      </div>
      <div className="quiz-progress"><span style={{ width: `${progres}%` }} /></div>

      <section className="quiz-card tka-question-card">
        <QuestionBody
          key={pertanyaanAktif.id}
          q={pertanyaanAktif}
          stimulus={pertanyaanAktif.stimulus_id ? stimuliById.get(pertanyaanAktif.stimulus_id) || "" : ""}
          mapel={mapel === "mtk" ? "mtk" : "bi"}
          jawaban={jawaban[pertanyaanAktif.id]}
          onPg={(i) => pilihPg(pertanyaanAktif.id, i)}
          onMcma={(i) => toggleMcma(pertanyaanAktif.id, i)}
          onKategori={(baris, nilai) => setKategori(pertanyaanAktif.id, baris, nilai)}
          onIsian={(teks) => setIsian(pertanyaanAktif.id, teks)}
        />

        <div className="tka-nav-row">
          <button type="button" className="button secondary" disabled={aktif === 0} onClick={() => setAktif((v) => Math.max(0, v - 1))}>Sebelumnya</button>
          <button type="button" className="button secondary" disabled={aktif >= totalSoal - 1} onClick={() => setAktif((v) => Math.min(totalSoal - 1, v + 1))}>Berikutnya</button>
        </div>
      </section>

      <section className="tka-grid-card" aria-label="Navigasi soal">
        <h3 className="tka-grid-title">Pilih nomor soal</h3>
        <div className="tka-grid" role="grid">
          {paket.questions.map((q, i) => {
            const dijawab = jawabanSudah(q, jawaban);
            const isAktif = i === aktif;
            const cls = ["tka-grid-btn"];
            if (dijawab) cls.push("dijawab");
            if (isAktif) cls.push("aktif");
            return <button
              key={q.id}
              type="button"
              className={cls.join(" ")}
              aria-label={`Soal ${i + 1}${dijawab ? " terjawab" : " belum dijawab"}`}
              aria-current={isAktif}
              onClick={() => setAktif(i)}
            >{i + 1}</button>;
          })}
        </div>
        <p className="tka-grid-legend">
          <span><i className="tka-dot dijawab" /> Terjawab</span>
          <span><i className="tka-dot" /> Belum</span>
        </p>
        {error && <div className="notice" role="alert">{error}</div>}
        <button type="button" className="button primary tka-submit-button" disabled={busyKirim} onClick={() => { void kirimJawaban(); }}>
          {busyKirim ? "Mengirim…" : "Kumpulkan jawaban"} <ArrowRight size={18} />
        </button>
      </section>
    </div>;
  }

  // Fase HASIL ------------------------------------------------------------
  if (fase === "hasil" && hasil && paket) {
    const hasilById = new Map(hasil.hasil.map((item) => [item.id, item]));
    const soalBahas = bahasId
      ? paket.questions.map((q, i) => ({ q, i, h: hasilById.get(q.id) })).find((item) => item.q.id === bahasId)
      : null;
    const labelHasil = konfigurasi?.label ?? labelDariBab(paket.bab);
    const multiBab = (konfigurasi?.multiBab ?? paket.bab.length > 1) || hasil.perBab.length > 1;

    // Tampilan BAHAS — detail satu soal.
    if (tampilanHasil === "bahas" && soalBahas && soalBahas.h) {
      const { q, i, h } = soalBahas;
      return <div className="student-alignment tka-screen latihan-screen">
        <div className="content-toolbar">
          <button type="button" className="back-link" onClick={() => setBahasId(null)}><X size={18} /> Daftar soal</button>
          <span className="pill-label">Bahas soal — {labelHasil}</span>
        </div>

        <section className="quiz-card latihan-bahas-card">
          <p className="eyebrow">SOAL {i + 1} DARI {totalSoal}</p>
          <p>
            <span className={`latihan-bahas-badge${h.benar ? " benar" : " salah"}`}>
              {h.benar ? "✓ Jawabanmu benar" : "✗ Jawabanmu salah"}
            </span>
            {(h.detik !== null && h.detik !== undefined) && <span className="latihan-bahas-badge"> · {h.detik} dtk</span>}
          </p>
          <BahasDetail q={q} h={h} jawaban={jawaban[q.id]} stimulus={q.stimulus_id ? stimuliById.get(q.stimulus_id) || "" : ""} mapel={mapel} />
          <div className="tka-nav-row">
            <button
              type="button"
              className="button secondary"
              disabled={i === 0}
              onClick={() => setBahasId(paket.questions[Math.max(0, i - 1)].id)}
            >Soal sebelumnya</button>
            <button
              type="button"
              className="button secondary"
              disabled={i >= totalSoal - 1}
              onClick={() => setBahasId(paket.questions[Math.min(totalSoal - 1, i + 1)].id)}
            >Soal berikutnya</button>
          </div>
        </section>

        <div className="tka-hasil-actions">
          <button type="button" className="button secondary" onClick={() => setBahasId(null)}>Kembali ke daftar soal</button>
          <button type="button" className="button secondary" onClick={() => setTampilanHasil("ringkasan")}>Kembali ke hasil</button>
        </div>
      </div>;
    }

    // Tampilan BAHAS — grid nomor soal.
    if (tampilanHasil === "bahas") {
      return <div className="student-alignment tka-screen latihan-screen">
        <div className="content-toolbar">
          <button type="button" className="back-link" onClick={() => setTampilanHasil("ringkasan")}><X size={18} /> Hasil</button>
          <span className="pill-label">Bahas soal — {labelHasil}</span>
        </div>

        <section className="quiz-card">
          <h2 className="tka-title">Bahas soal</h2>
          <p className="latihan-pilih-desc">Ketuk satu nomor untuk melihat jawaban dan alasannya. Kamu bebas memilih soal mana pun, berulang kali.</p>
          <div className="tka-grid" role="grid">
            {paket.questions.map((q, idx) => {
              const h = hasilById.get(q.id);
              const benar = !!h && h.benar;
              return <button
                key={q.id}
                type="button"
                className={`tka-grid-btn latihan-bahas-grid-btn${benar ? " benar" : " salah"}`}
                aria-label={`Soal ${idx + 1}${benar ? " benar" : " salah"}`}
                onClick={() => setBahasId(q.id)}
              >
                <span>{idx + 1}</span>
                <span className="latihan-bahas-tanda" aria-hidden="true">{benar ? "✓" : "✗"}</span>
                {(h?.detik !== null && h?.detik !== undefined) && <span className="latihan-bahas-tanda" aria-hidden="true">{h?.detik} dtk</span>}
              </button>;
            })}
          </div>
          <p className="tka-grid-legend">
            <span><i className="tka-dot latihan-dot-benar" /> Benar</span>
            <span><i className="tka-dot latihan-dot-salah" /> Salah</span>
          </p>
        </section>

        <div className="tka-hasil-actions">
          <button type="button" className="button secondary" onClick={() => setTampilanHasil("ringkasan")}>Kembali ke hasil</button>
        </div>
      </div>;
    }

    // Tampilan HASIL — ringkasan skor.
    return <div className="student-alignment tka-screen latihan-screen">
      <div className="content-toolbar">
        <Link href="/" className="back-link"><X size={18} /> Tutup</Link>
        <span className="pill-label">Latihan — {labelHasil}</span>
      </div>

      <section className="quiz-card tka-hasil-card">
        <p className="eyebrow">LATIHAN SELESAI</p>
        <div className="tka-skor">{Math.round(hasil.skor * 10) / 10}</div>
        <p className="tka-skor-sub">Benar {hasil.benar} dari {hasil.total} soal</p>
        {(hasil.durasiDetik !== null && hasil.durasiDetik !== undefined) && (
          <p className="tka-skor-sub">Durasi {formatDurasi(hasil.durasiDetik)}{(hasil.rataDetikPerSoal !== null && hasil.rataDetikPerSoal !== undefined) ? ` · rata-rata ${hasil.rataDetikPerSoal.toFixed(1)} dtk/soal` : ""}</p>
        )}
        {hasil.benar === hasil.total && <p className="tka-empty">Semua benar — hebat, {displayName}!</p>}
        {paket.kurang && <div className="notice" role="status">
          Soal yang ada hanya {paket.jumlahDiberi} dari {paket.jumlahDiminta} yang diminta — semuanya sudah dikasih.
        </div>}
        {multiBab && hasil.perBab.length > 1 && <div className="latihan-topik-bab">
          <h3 className="latihan-topik-judul">Hasil per bab</h3>
          <ul className="latihan-topik-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {hasil.perBab.map((baris) => <li key={baris.bab} className="latihan-topik-btn" style={{ cursor: "default" }}>
              <span>{baris.bab}</span>
              <span className="latihan-topik-jumlah">{baris.benar}/{baris.total}{(baris.rataDetikPerSoal !== null && baris.rataDetikPerSoal !== undefined) ? ` · ${baris.rataDetikPerSoal.toFixed(1)} dtk/soal` : ""}</span>
            </li>)}
          </ul>
        </div>}
        {error && <div className="notice" role="alert">{error}</div>}
      </section>

      <div className="tka-hasil-actions">
        <button type="button" className="button primary" onClick={() => setTampilanHasil("bahas")}>
          Bahas soal <ArrowRight size={18} />
        </button>
        <button type="button" className="button secondary" disabled={busyPaket || !konfigurasi} onClick={ulangiLatihan}>Ulangi latihan ini</button>
        <button type="button" className="button secondary" onClick={kembaliKePilih}>Pilih latihan lain</button>
        <Link className="button secondary" href="/">Kembali ke Beranda</Link>
      </div>
    </div>;
  }

  // Fallback (mis. fase mengerjakan tanpa paket — reload).
  return <div className="student-alignment tka-screen latihan-screen">
    <div className="content-toolbar">
      <Link href="/" className="back-link"><X size={18} /> Tutup</Link>
      <span className="pill-label">Latihan biasa</span>
    </div>
    <div className="message-card">
      <p>Paket latihan tidak ditemukan. Mulai lagi dari awal, ya.</p>
      <button type="button" className="button primary" onClick={kembaliKePilih}>Pilih latihan</button>
    </div>
  </div>;
}

// Detail bahas satu soal: pertanyaan + opsi (statis) + jawaban murid +
// jawaban benar (kunci) + pembahasan. Tidak ada panggilan server di sini.
function BahasDetail({ q, h, jawaban, stimulus, mapel }: { q: TkaQuestion; h: TkaHasilItem; jawaban: unknown; stimulus: string; mapel: MapelK6 }) {
  if (q.tipe_soal === "pg") {
    const kunciIdx = parseKunciHuruf(h.kunci)[0] ?? -1;
    const muridIdx = typeof jawaban === "number" ? jawaban : -1;
    return <div className="latihan-bahas-detail">
      {stimulus && <div className="tka-stimulus"><span className="tka-stimulus-label">{mapel === "mtk" ? "Data" : "Bacaan"}</span><p className="tka-stimulus-text">{stimulus}</p></div>}
      <p className="question-text tka-pertanyaan">{q.pertanyaan}</p>
      <div className="latihan-opsi-list" role="list" aria-label="Pilihan jawaban">
        {q.opsi.map((text, i) => {
          const isKunci = i === kunciIdx;
          const isMurid = i === muridIdx;
          const cls = ["latihan-opsi"];
          if (isKunci) cls.push("latihan-opsi-benar");
          else if (isMurid) cls.push("latihan-opsi-salah");
          return <div key={i} className={cls.join(" ")} role="listitem">
            <span>{text}</span>
            {isKunci && <span className="latihan-opsi-tag">Kunci</span>}
            {isMurid && <span className="latihan-opsi-tag">Jawabanmu</span>}
          </div>;
        })}
      </div>
      {muridIdx < 0 && <p className="tka-empty">Soal ini tidak kamu jawab.</p>}
      <p className="latihan-bahas-kunci"><strong>Jawaban benar:</strong> {h.kunci}</p>
      <p className="latihan-bahas-pembahasan">{h.pembahasan}</p>
    </div>;
  }

  if (q.tipe_soal === "mcma") {
    const kunciSet = new Set(parseKunciHuruf(h.kunci));
    const muridSet = new Set(Array.isArray(jawaban) ? (jawaban as number[]) : []);
    return <div className="latihan-bahas-detail">
      {stimulus && <div className="tka-stimulus"><span className="tka-stimulus-label">{mapel === "mtk" ? "Data" : "Bacaan"}</span><p className="tka-stimulus-text">{stimulus}</p></div>}
      <p className="question-text tka-pertanyaan">{q.pertanyaan}</p>
      <p className="tka-hint">Jawaban benar lebih dari satu.</p>
      <div className="latihan-opsi-list" role="list" aria-label="Pilihan jawaban">
        {q.opsi.map((text, i) => {
          const isKunci = kunciSet.has(i);
          const isMurid = muridSet.has(i);
          const cls = ["latihan-opsi"];
          if (isKunci) cls.push("latihan-opsi-benar");
          else if (isMurid) cls.push("latihan-opsi-salah");
          return <div key={i} className={cls.join(" ")} role="listitem">
            <span className="tka-check-box" aria-hidden="true">{isMurid ? <Check size={14} /> : null}</span>
            <span>{text}</span>
            {isKunci && <span className="latihan-opsi-tag">Kunci</span>}
            {isMurid && <span className="latihan-opsi-tag">Jawabanmu</span>}
          </div>;
        })}
      </div>
      {muridSet.size === 0 && <p className="tka-empty">Soal ini tidak kamu jawab.</p>}
      <p className="latihan-bahas-kunci"><strong>Jawaban benar:</strong> {h.kunci}</p>
      <p className="latihan-bahas-pembahasan">{h.pembahasan}</p>
    </div>;
  }

  if (q.tipe_soal === "isian") {
    const muridTeks = typeof jawaban === "string" && jawaban.trim() !== "" ? jawaban.trim() : "";
    return <div className="latihan-bahas-detail">
      {stimulus && <div className="tka-stimulus"><span className="tka-stimulus-label">{mapel === "mtk" ? "Data" : "Bacaan"}</span><p className="tka-stimulus-text">{stimulus}</p></div>}
      <p className="question-text tka-pertanyaan">{q.pertanyaan}</p>
      {muridTeks !== ""
        ? <p className="latihan-bahas-jawabanmu"><strong>Jawabanmu:</strong> <span className={h.benar ? "latihan-teks-benar" : "latihan-teks-salah"}>{muridTeks}</span></p>
        : <p className="tka-empty">Soal ini tidak kamu jawab.</p>}
      <p className="latihan-bahas-kunci"><strong>Jawaban benar:</strong> {h.kunci}</p>
      <p className="latihan-bahas-pembahasan">{h.pembahasan}</p>
    </div>;
  }

  // kategori
  const { pernyataan } = deteksiKategori(q.opsi);
  const kunciKat = parseKunciKategori(h.kunci);
  const muridKat = Array.isArray(jawaban) ? (jawaban as string[]) : ["", "", ""];
  return <div className="latihan-bahas-detail">
    {stimulus && <div className="tka-stimulus"><span className="tka-stimulus-label">{mapel === "mtk" ? "Data" : "Bacaan"}</span><p className="tka-stimulus-text">{stimulus}</p></div>}
    <p className="question-text tka-pertanyaan">{q.pertanyaan}</p>
    <div className="tka-kategori" role="group" aria-label="Pembahasan per pernyataan">
      {pernyataan.map((text, baris) => {
        const benar = muridKat[baris] === kunciKat[baris] && muridKat[baris] !== "";
        return <div className="tka-kategori-row" key={baris}>
          <p className="tka-kategori-text">{text}</p>
          <p className="latihan-bahas-kat-jawaban">
            <span className={benar ? "latihan-teks-benar" : "latihan-teks-salah"}>
              {benar ? "✓" : "✗"} Jawabanmu: {muridKat[baris] || "—"}
            </span>
            <span> · Kunci: {kunciKat[baris] || "—"}</span>
          </p>
        </div>;
      })}
    </div>
    <p className="latihan-bahas-kunci"><strong>Jawaban benar:</strong> {h.kunci}</p>
    <p className="latihan-bahas-pembahasan">{h.pembahasan}</p>
  </div>;
}
