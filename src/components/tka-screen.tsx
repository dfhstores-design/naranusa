"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, Clock3, Flag, Lock, X } from "lucide-react";
import AppShell, { useSessionUser } from "@/components/app-shell";
import {
  ApiError,
  gasAction,
  isGasStaging,
  readGasStagingFromUrl,
  TkaPackage,
  TkaQuestion,
  TkaSubmitResult,
} from "@/lib/api";
import { readSessionToken } from "@/lib/session";
import "@/components/student-alignment.css";
import "@/components/mockup.css";
import "@/components/tka.css";

type Mapel = "mtk" | "bi";
type Fase = "mulai" | "mengerjakan" | "hasil";

export type Jawaban = Record<string, number | number[] | string[] | string>;

const MAPEL_LABEL: Record<Mapel, string> = {
  mtk: "Matematika",
  bi: "Bahasa Indonesia",
};

function bacaMapel(): Mapel {
  if (typeof window === "undefined") return "mtk";
  const params = new URLSearchParams(window.location.search);
  const value = params.get("mapel");
  return value === "bi" ? "bi" : "mtk";
}

type DeteksiKategori = { labels: [string, string]; pernyataan: string[] };

// Pernyataan kategori di backend masih membawa awalan seperti
// "Benar/Salah: ..." atau "Tentukan Sesuai atau Tidak Sesuai: ...".
// Fungsi ini membersihkan awalan itu dan memilih pasangan label tombol.
export function deteksiKategori(opsi: string[]): DeteksiKategori {
  let pakaiSesuai = false;
  const pernyataan = opsi.map((raw) => {
    let text = raw.trim();
    const lower = text.toLowerCase();
    if (lower.includes("sesuai") && lower.includes("tidak sesuai")) pakaiSesuai = true;
    const patterns = [
      /^tentukan\s+sesuai\s+atau\s+tidak\s+sesuai\s*[:.\-]\s*/i,
      /^tentukan\s+benar\s+atau\s+salah\s*[:.\-]\s*/i,
      /^sesuai\s+atau\s+tidak\s+sesuai\s*[:.\-]\s*/i,
      /^benar\s+atau\s+salah\s*[:.\-]\s*/i,
      /^sesuai\s*\/\s*tidak\s+sesuai\s*[:.\-]\s*/i,
      /^benar\s*\/\s*salah\s*[:.\-]\s*/i,
      /^sesuai\s*[:.\-]\s*/i,
      /^benar\s*[:.\-]\s*/i,
    ];
    for (const pattern of patterns) {
      if (pattern.test(text)) {
        text = text.replace(pattern, "").trim();
        break;
      }
    }
    return text;
  });
  return {
    labels: pakaiSesuai ? ["Sesuai", "Tidak Sesuai"] : ["Benar", "Salah"],
    pernyataan,
  };
}

function formatWaktu(detik: number): string {
  const aman = Math.max(0, detik);
  const m = Math.floor(aman / 60);
  const s = aman % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function TkaScreen() {
  return <AppShell audience="student" title="Simulasi TKA"><TkaContent /></AppShell>;
}

type LanggananEntry = {
  jenjang: string;
  status: string;
  premium: boolean;
  via?: string;
  tka: boolean;
  dalam_tenggang: boolean;
  peringatan?: string | null;
  trial_tersisa_hari?: number;
  habis_pada?: string | null;
};
type LanggananResponse = { ok: boolean; username?: string; langganan: LanggananEntry[]; switch?: { custom?: boolean; uts?: boolean; uas?: boolean; tka?: boolean } };

function TkaContent() {
  const user = useSessionUser();
  const [mapel, setMapel] = useState<Mapel>("mtk");
  const [staging, setStaging] = useState(false);
  const [fase, setFase] = useState<Fase>("mulai");
  const [paket, setPaket] = useState<TkaPackage | null>(null);
  const [jawaban, setJawaban] = useState<Jawaban>({});
  const [ragu, setRagu] = useState<Set<string>>(() => new Set());
  const [aktif, setAktif] = useState(0);
  const [sisaDetik, setSisaDetik] = useState(0);
  const [busyMulai, setBusyMulai] = useState(false);
  const [busyKirim, setBusyKirim] = useState(false);
  const [busyFollowUp, setBusyFollowUp] = useState(false);
  const [hasil, setHasil] = useState<TkaSubmitResult | null>(null);
  const [hasilJenis, setHasilJenis] = useState<"tka" | "followup">("tka");
  const [error, setError] = useState("");
  const [networkError, setNetworkError] = useState(false);
  const [lockMsg, setLockMsg] = useState("");
  const [langgananK6, setLanggananK6] = useState<LanggananEntry | null>(null);
  const [switchTka, setSwitchTka] = useState(false);
  const submitRef = useRef<() => void>(() => {});

  const tkaTerkunci = switchTka && !!langgananK6 && !langgananK6.tka && langgananK6.status === "habis";
  const trialTersedia = !!langgananK6 && !langgananK6.premium && langgananK6.status === "gratis";

  useEffect(() => {
    readGasStagingFromUrl();
    setMapel(bacaMapel());
    setStaging(isGasStaging());
  }, []);

  // Status langganan untuk gating TKA (server tetap penegak).
  useEffect(() => {
    let active = true;
    const token = readSessionToken();
    if (!token) return;
    gasAction<LanggananResponse>("langganan.status", { token }).then((res) => {
      if (!active || !res.ok) return;
      const entry = res.langganan.find((item) => item.jenjang === "K6") || null;
      setLanggananK6(entry);
      setSwitchTka(res.switch?.tka === true);
    }).catch(() => { /* abaikan; server penegak */ });
    return () => { active = false; };
  }, []);

  // Timer mundur selama fase mengerjakan.
  useEffect(() => {
    if (fase !== "mengerjakan" || !paket) return;
    if (sisaDetik <= 0) {
      // Waktu habis → kumpulkan otomatis (hanya bila ada paket aktif).
      submitRef.current();
      return;
    }
    const timer = window.setTimeout(() => setSisaDetik((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [fase, paket, sisaDetik]);

  const pertanyaanAktif = paket ? paket.questions[aktif] : null;
  const totalSoal = paket?.totalSoal ?? 0;
  const jumlahDijawab = paket
    ? paket.questions.reduce((acc, q) => acc + (jawabanSudah(q, jawaban) ? 1 : 0), 0)
    : 0;
  const durasiTotal = paket ? paket.durasiMenit * 60 : 0;

  const stimuliById = useMemo(() => {
    const map = new Map<string, string>();
    paket?.stimuli.forEach((s) => map.set(s.id, s.isi));
    return map;
  }, [paket]);

  async function mulaiSimulasi() {
    if (busyMulai) return;
    const token = readSessionToken();
    if (!token) {
      setError("Sesi belajar tidak ditemukan. Masuk kembali, ya.");
      return;
    }
    setBusyMulai(true);
    setError("");
    setLockMsg("");
    setNetworkError(false);
    try {
      const response = await gasAction<TkaPackage>("tka.getPackage", { token, mapel });
      setPaket(response);
      setJawaban({});
      setRagu(new Set());
      setAktif(0);
      setSisaDetik(response.durasiMenit * 60);
      setHasil(null);
      setHasilJenis(response.jenis);
      setFase("mengerjakan");
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "PREMIUM_REQUIRED") {
        setLockMsg(reason.message);
      } else if (reason instanceof ApiError && reason.code === "NETWORK") {
        setNetworkError(true);
        setError("Simulasi TKA butuh internet. Periksa internet, lalu coba lagi.");
      } else {
        setError(reason instanceof Error ? reason.message : "Belum bisa memuat paket TKA. Coba lagi.");
      }
    } finally {
      setBusyMulai(false);
    }
  }

  async function kirimJawaban(otomatis = false) {
    if (!paket || busyKirim) return;
    const token = readSessionToken();
    if (!token) {
      setError("Sesi belajar tidak ditemukan. Masuk kembali, ya.");
      return;
    }
    const belum = paket.questions.length - paket.questions.reduce((acc, q) => acc + (jawabanSudah(q, jawaban) ? 1 : 0), 0);
    if (!otomatis) {
      const pesan = belum > 0
        ? `Kumpulkan sekarang? Masih ada ${belum} soal yang belum dijawab dan akan dihitung salah.`
        : "Kumpulkan sekarang? Jawaban tidak bisa diubah lagi.";
      if (!window.confirm(pesan)) return;
    }
    setBusyKirim(true);
    setError("");
    setNetworkError(false);
    try {
      const response = await gasAction<TkaSubmitResult>("tka.submit", {
        token,
        attemptId: paket.attemptId,
        jawaban: bangunPayloadJawaban(paket, jawaban),
      });
      setHasil(response);
      setHasilJenis(paket.jenis);
      setFase("hasil");
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "NETWORK") {
        setNetworkError(true);
        setError("Simulasi TKA butuh internet. Periksa internet, lalu coba lagi.");
      } else {
        setError(reason instanceof Error ? reason.message : "Jawaban belum terkirim. Coba lagi.");
      }
    } finally {
      setBusyKirim(false);
    }
  }

  // Daftarkan submit ke ref supaya timer bisa memanggil versi terbaru.
  submitRef.current = () => { void kirimJawaban(true); };

  async function mulaiFollowUp() {
    if (busyFollowUp) return;
    const token = readSessionToken();
    if (!token) return;
    setBusyFollowUp(true);
    setError("");
    setNetworkError(false);
    try {
      const response = await gasAction<TkaPackage>("tka.followUp", { token, mapel });
      setPaket(response);
      setJawaban({});
      setRagu(new Set());
      setAktif(0);
      setSisaDetik(response.durasiMenit * 60);
      setHasil(null);
      setHasilJenis("followup");
      setFase("mengerjakan");
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "NETWORK") {
        setNetworkError(true);
        setError("Simulasi TKA butuh internet. Periksa internet, lalu coba lagi.");
      } else {
        setError(reason instanceof Error ? reason.message : "Belum bisa memuat soal latihan tambahan. Coba lagi.");
      }
    } finally {
      setBusyFollowUp(false);
    }
  }

  function pilihPg(qId: string, index: number) {
    setJawaban((prev) => ({ ...prev, [qId]: index }));
  }

  function toggleMcma(qId: string, index: number) {
    setJawaban((prev) => {
      const current = Array.isArray(prev[qId]) ? (prev[qId] as number[]) : [];
      const next = current.includes(index)
        ? current.filter((v) => v !== index)
        : [...current, index].sort((a, b) => a - b);
      return { ...prev, [qId]: next };
    });
  }

  function setKategori(qId: string, baris: number, nilai: string) {
    setJawaban((prev) => {
      const current = Array.isArray(prev[qId]) ? ([...(prev[qId] as string[])] as string[]) : ["", "", ""];
      while (current.length < 3) current.push("");
      current[baris] = nilai;
      return { ...prev, [qId]: current };
    });
  }

  function setIsian(qId: string, teks: string) {
    setJawaban((prev) => ({ ...prev, [qId]: teks }));
  }

  function toggleRagu(qId: string) {
    setRagu((prev) => {
      const next = new Set(prev);
      if (next.has(qId)) next.delete(qId);
      else next.add(qId);
      return next;
    });
  }

  function resetKeMulai() {
    setPaket(null);
    setJawaban({});
    setRagu(new Set());
    setAktif(0);
    setSisaDetik(0);
    setHasil(null);
    setError("");
    setNetworkError(false);
    setFase("mulai");
  }

  const displayName = user?.nama_tampilan?.trim() || user?.username || "Teman";

  // Fase MULAI ------------------------------------------------------------
  if (fase === "mulai") {
    return <div className="student-alignment tka-screen">
      <div className="content-toolbar">
        <Link href="/" className="back-link"><X size={18} /> Tutup</Link>
        <span className="pill-label">Simulasi TKA</span>
      </div>

      <section className="quiz-card tka-start-card">
        <h2 className="tka-title">Simulasi TKA — {MAPEL_LABEL[mapel]}</h2>
        <ul className="tka-start-info">
          <li>30 soal, 75 menit.</li>
          <li>Jawaban dinilai di akhir — tidak ada pembahasan selama mengerjakan.</li>
          <li>Kalau waktunya habis, jawabanmu tetap dikumpulkan otomatis.</li>
        </ul>

        {!staging && <div className="message-card tka-pilot-card">
          <div className="tka-pilot-lock"><Lock size={22} /></div>
          <p>Simulasi TKA masih uji coba — buka lewat tautan pilot dari guru.</p>
          <Link className="button secondary" href="/">Kembali ke Beranda</Link>
        </div>}

        {staging && <>
          {error && <div className="notice" role="alert">{error}</div>}
          {lockMsg && <div className="notice" role="status">{lockMsg}</div>}
          {trialTersedia && switchTka && <span className="pill-label">Trial 7 hari</span>}
          {tkaTerkunci ? (
            <button
              type="button"
              className="button primary tka-start-button"
              style={{ opacity: 0.55, filter: "grayscale(0.6)", cursor: "not-allowed" }}
              onClick={() => setLockMsg("Fitur ini berbayar. Minta wali untuk berlangganan, ya.")}
            >
              Mulai simulasi <Lock size={18} />
            </button>
          ) : (
            <button type="button" className="button primary tka-start-button" disabled={busyMulai} onClick={() => { void mulaiSimulasi(); }}>
              {busyMulai ? "Menyiapkan paket…" : "Mulai simulasi"} <ArrowRight size={18} />
            </button>
          )}
        </>}
      </section>
    </div>;
  }

  // Fase MENGERJAKAN ------------------------------------------------------
  if (fase === "mengerjakan" && paket && pertanyaanAktif) {
    const menitMerah = sisaDetik < 5 * 60;
    const progres = durasiTotal > 0 ? ((durasiTotal - sisaDetik) / durasiTotal) * 100 : 0;

    if (networkError) {
      return <div className="student-alignment tka-screen">
        <div className="content-toolbar">
          <Link href="/" className="back-link"><X size={18} /> Tutup</Link>
          <span className="pill-label">Simulasi TKA</span>
        </div>
        <div className="message-card">
          <p>Simulasi TKA butuh internet. Periksa internet, lalu coba lagi.</p>
          <button type="button" className="button primary" disabled={busyKirim} onClick={() => { setNetworkError(false); void kirimJawaban(true); }}>Coba lagi</button>
        </div>
      </div>;
    }

    return <div className="student-alignment tka-screen">
      <div className="content-toolbar">
        <button type="button" className="back-link" onClick={() => {
          if (window.confirm("Keluar dari simulasi? Jawaban yang belum dikumpulkan akan hilang.")) resetKeMulai();
        }}><X size={18} /> Keluar</button>
        <span className="pill-label">{paket.jenis === "followup" ? "Latihan 5 soal" : "Simulasi TKA"} — {MAPEL_LABEL[mapel]}</span>
      </div>

      <div className="tka-header">
        <div className={`tka-timer${menitMerah ? " red" : ""}`} aria-live="polite">
          <Clock3 size={18} aria-hidden="true" /> {formatWaktu(sisaDetik)}
        </div>
        <div className="question-counter">Soal {aktif + 1} / {totalSoal} · Terjawab {jumlahDijawab}</div>
      </div>
      <div className="quiz-progress"><span style={{ width: `${progres}%` }} /></div>

      <section className="quiz-card tka-question-card">
        <QuestionBody
          key={pertanyaanAktif.id}
          q={pertanyaanAktif}
          stimulus={pertanyaanAktif.stimulus_id ? stimuliById.get(pertanyaanAktif.stimulus_id) || "" : ""}
          mapel={mapel}
          jawaban={jawaban[pertanyaanAktif.id]}
          onPg={(i) => pilihPg(pertanyaanAktif.id, i)}
          onMcma={(i) => toggleMcma(pertanyaanAktif.id, i)}
          onKategori={(baris, nilai) => setKategori(pertanyaanAktif.id, baris, nilai)}
          onIsian={(teks) => setIsian(pertanyaanAktif.id, teks)}
        />

        <div className="tka-nav-row">
          <button type="button" className="button secondary" disabled={aktif === 0} onClick={() => setAktif((v) => Math.max(0, v - 1))}>Sebelumnya</button>
          <button
            type="button"
            className={`flag-button ${ragu.has(pertanyaanAktif.id) ? " marked" : ""}`}
            onClick={() => toggleRagu(pertanyaanAktif.id)}
            aria-pressed={ragu.has(pertanyaanAktif.id)}
          >
            <Flag size={18} fill={ragu.has(pertanyaanAktif.id) ? "currentColor" : "none"} />
            {ragu.has(pertanyaanAktif.id) ? "Ragu-ragu ditandai" : "Ragu-ragu"}
          </button>
          <button type="button" className="button secondary" disabled={aktif >= totalSoal - 1} onClick={() => setAktif((v) => Math.min(totalSoal - 1, v + 1))}>Berikutnya</button>
        </div>
      </section>

      <section className="tka-grid-card" aria-label="Navigasi soal">
        <h3 className="tka-grid-title">Pilih nomor soal</h3>
        <div className="tka-grid" role="grid">
          {paket.questions.map((q, i) => {
            const dijawab = jawabanSudah(q, jawaban);
            const isRagu = ragu.has(q.id);
            const isAktif = i === aktif;
            const cls = ["tka-grid-btn"];
            if (dijawab) cls.push("dijawab");
            if (isRagu) cls.push("ragu");
            if (isAktif) cls.push("aktif");
            return <button
              key={q.id}
              type="button"
              className={cls.join(" ")}
              aria-label={`Soal ${i + 1}${dijawab ? " terjawab" : " belum dijawab"}${isRagu ? " ragu-ragu" : ""}`}
              aria-current={isAktif}
              onClick={() => setAktif(i)}
            >{i + 1}</button>;
          })}
        </div>
        <p className="tka-grid-legend">
          <span><i className="tka-dot dijawab" /> Terjawab</span>
          <span><i className="tka-dot ragu" /> Ragu-ragu</span>
          <span><i className="tka-dot" /> Belum</span>
        </p>
        {error && <div className="notice" role="alert">{error}</div>}
        <button type="button" className="button primary tka-submit-button" disabled={busyKirim} onClick={() => { void kirimJawaban(false); }}>
          {busyKirim ? "Mengirim…" : "Kumpulkan jawaban"} <ArrowRight size={18} />
        </button>
      </section>
    </div>;
  }

  // Fase HASIL ------------------------------------------------------------
  if (fase === "hasil" && hasil && paket) {
    const rapor = Object.entries(hasil.skorPerIndikator || {})
      .map(([indikator, row]) => ({ indikator, benar: row.benar, total: row.total, rasio: row.total > 0 ? row.benar / row.total : 0 }))
      .sort((a, b) => a.rasio - b.rasio);
    const soalSalah = paket.questions
      .map((q) => ({ q, h: hasil.hasil.find((item) => item.id === q.id) }))
      .filter((item): item is { q: TkaQuestion; h: NonNullable<typeof item.h> } => !!item.h && !item.h.benar);

    return <div className="student-alignment tka-screen">
      <div className="content-toolbar">
        <Link href="/" className="back-link"><X size={18} /> Tutup</Link>
        <span className="pill-label">{hasilJenis === "followup" ? "Latihan 5 soal" : "Simulasi TKA"} — {MAPEL_LABEL[mapel]}</span>
      </div>

      <section className="quiz-card tka-hasil-card">
        <p className="eyebrow">{hasilJenis === "followup" ? "LATIHAN TAMBAHAN SELESAI" : "SIMULASI SELESAI"}</p>
        <div className="tka-skor">{Math.round(hasil.skor * 10) / 10}</div>
        <p className="tka-skor-sub">Benar {hasil.benar} dari {hasil.total} soal</p>
        {hasil.terlambat && <p className="notice" role="status">Waktu habis — jawaban tetap dinilai.</p>}
        {error && <div className="notice" role="alert">{error}</div>}
      </section>

      <section className="quiz-card tka-rapor-card" aria-labelledby="tka-rapor-title">
        <h3 id="tka-rapor-title">Rapor per indikator</h3>
        {rapor.length === 0
          ? <p className="tka-empty">Belum ada data indikator.</p>
          : <ul className="tka-rapor-list">
            {rapor.map((row) => <li key={row.indikator}>
              <span className="tka-rapor-label">{row.indikator}</span>
              <span className="tka-rapor-bar"><span style={{ width: `${Math.round(row.rasio * 100)}%` }} /></span>
              <span className="tka-rapor-count">{row.benar}/{row.total}</span>
            </li>)}
          </ul>}
      </section>

      <section className="quiz-card tka-salah-card" aria-labelledby="tka-salah-title">
        <h3 id="tka-salah-title">Soal yang salah ({soalSalah.length})</h3>
        {soalSalah.length === 0
          ? <p className="tka-empty">Semua benar — hebat, {displayName}!</p>
          : <ol className="tka-salah-list">
            {soalSalah.map(({ q, h }) => <li key={q.id} className="tka-salah-item">
              <p className="tka-salah-pertanyaan">{q.pertanyaan}</p>
              {q.tipe_soal === "isian" && <p className="tka-salah-jawabanmu">
                <strong>Jawabanmu:</strong> {(() => {
                  const raw = jawaban[q.id];
                  return typeof raw === "string" && raw.trim() !== "" ? raw : "—";
                })()}
              </p>}
              <p className="tka-salah-kunci"><strong>Jawaban benar:</strong> {h.kunci}</p>
              <p className="tka-salah-pembahasan">{h.pembahasan}</p>
            </li>)}
          </ol>}
      </section>

      <div className="tka-hasil-actions">
        {hasilJenis === "tka" && <button type="button" className="button primary" disabled={busyFollowUp} onClick={() => { void mulaiFollowUp(); }}>
          {busyFollowUp ? "Menyiapkan…" : "Latihan 5 soal"} <ArrowRight size={18} />
        </button>}
        <button type="button" className="button secondary" onClick={resetKeMulai}>Ulangi simulasi</button>
        <Link className="button secondary" href="/">Kembali ke Beranda</Link>
      </div>
    </div>;
  }

  // Fallback (mis. fase mengerjakan tanpa paket — reload).
  return <div className="student-alignment tka-screen">
    <div className="content-toolbar">
      <Link href="/" className="back-link"><X size={18} /> Tutup</Link>
      <span className="pill-label">Simulasi TKA</span>
    </div>
    <div className="message-card">
      <p>Paket simulasi tidak ditemukan. Mulai lagi dari awal, ya.</p>
      <button type="button" className="button primary" onClick={resetKeMulai}>Mulai lagi</button>
    </div>
  </div>;
}

export function jawabanSudah(q: TkaQuestion, jawaban: Jawaban): boolean {
  const value = jawaban[q.id];
  if (q.tipe_soal === "pg") return typeof value === "number";
  if (q.tipe_soal === "mcma") return Array.isArray(value) && value.length > 0;
  if (q.tipe_soal === "isian") return typeof value === "string" && value.trim() !== "";
  return Array.isArray(value) && value.length === 3 && value.every((v) => typeof v === "string" && v.trim() !== "");
}

export function bangunPayloadJawaban(paket: TkaPackage, jawaban: Jawaban): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  paket.questions.forEach((q) => {
    const value = jawaban[q.id];
    if (value === undefined || value === null) return;
    if (q.tipe_soal === "pg") {
      if (typeof value === "number") out[q.id] = value;
    } else if (q.tipe_soal === "mcma") {
      if (Array.isArray(value) && value.length > 0) out[q.id] = value as number[];
    } else if (q.tipe_soal === "isian") {
      if (typeof value === "string") {
        const teks = value.trim();
        if (teks !== "") out[q.id] = teks;
      }
    } else {
      const arr = value as string[];
      if (Array.isArray(arr) && arr.length === 3 && arr.every((v) => typeof v === "string" && v.trim() !== "")) {
        out[q.id] = arr;
      }
    }
  });
  return out;
}

type QuestionBodyProps = {
  q: TkaQuestion;
  stimulus: string;
  mapel: Mapel;
  jawaban: unknown;
  onPg: (i: number) => void;
  onMcma: (i: number) => void;
  onKategori: (baris: number, nilai: string) => void;
  onIsian: (teks: string) => void;
};

export function QuestionBody({ q, stimulus, mapel, jawaban, onPg, onMcma, onKategori, onIsian }: QuestionBodyProps) {
  return <div className="tka-question-body">
    {stimulus && <div className="tka-stimulus">
      <span className="tka-stimulus-label">{mapel === "mtk" ? "Data" : "Bacaan"}</span>
      <p className="tka-stimulus-text">{stimulus}</p>
    </div>}
    <p className="question-text tka-pertanyaan">{q.pertanyaan}</p>

    {q.tipe_soal === "pg" && <div className="answer-options" role="radiogroup" aria-label="Pilih satu jawaban">
      {q.opsi.map((text, i) => {
        const selected = jawaban === i;
        return <button
          key={i}
          type="button"
          role="radio"
          aria-checked={selected}
          className={`answer-choice no-bullet${selected ? " selected" : ""}`}
          onClick={() => onPg(i)}
        >
          <span>{text}</span>
          {selected && <Check size={20} className="choice-check" />}
        </button>;
      })}
    </div>}

    {q.tipe_soal === "mcma" && <div className="tka-mcma">
      <p className="tka-hint">Jawaban benar lebih dari satu.</p>
      <div className="answer-options" role="group" aria-label="Pilih satu atau lebih jawaban">
        {q.opsi.map((text, i) => {
          const arr = Array.isArray(jawaban) ? (jawaban as number[]) : [];
          const selected = arr.includes(i);
          return <button
            key={i}
            type="button"
            role="checkbox"
            aria-checked={selected}
            className={`answer-choice no-bullet${selected ? " selected" : ""}`}
            onClick={() => onMcma(i)}
          >
            <span className="tka-check-box" aria-hidden="true">{selected ? <Check size={14} /> : null}</span>
            <span>{text}</span>
          </button>;
        })}
      </div>
    </div>}

    {q.tipe_soal === "isian" && <div className="answer-text-field">
      <label className="answer-text-label" htmlFor={`isian-${q.id}`}>Tulis jawabanmu</label>
      <input
        id={`isian-${q.id}`}
        className="answer-text-input"
        type="text"
        inputMode="text"
        maxLength={200}
        placeholder="Tulis jawabanmu di sini"
        value={typeof jawaban === "string" ? jawaban : ""}
        onChange={(event) => onIsian(event.target.value)}
        autoComplete="off"
      />
    </div>}

    {q.tipe_soal === "kategori" && (() => {
      const { labels, pernyataan } = deteksiKategori(q.opsi);
      const arr = Array.isArray(jawaban) && Array.isArray((jawaban as unknown[])[0] as unknown | string)
        ? (jawaban as string[])
        : Array.isArray(jawaban) && typeof (jawaban as unknown[])[0] === "string"
          ? (jawaban as string[])
          : ["", "", ""];
      return <div className="tka-kategori" role="group" aria-label="Tentukan untuk setiap pernyataan">
        {pernyataan.map((text, baris) => {
          const dipilih = arr[baris] || "";
          return <div className="tka-kategori-row" key={baris}>
            <p className="tka-kategori-text">{text}</p>
            <div className="tka-kategori-pair" role="radiogroup" aria-label={`Pernyataan ${baris + 1}`}>
              <button
                type="button"
                role="radio"
                aria-checked={dipilih === labels[0]}
                className={`tka-kategori-btn${dipilih === labels[0] ? " selected" : ""}`}
                onClick={() => onKategori(baris, labels[0])}
              >{labels[0]}</button>
              <button
                type="button"
                role="radio"
                aria-checked={dipilih === labels[1]}
                className={`tka-kategori-btn${dipilih === labels[1] ? " selected" : ""}`}
                onClick={() => onKategori(baris, labels[1])}
              >{labels[1]}</button>
            </div>
          </div>;
        })}
      </div>;
    })()}
  </div>;
}
