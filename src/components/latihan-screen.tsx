"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, X } from "lucide-react";
import AppShell, { useSessionUser } from "@/components/app-shell";
import {
  ApiError,
  gasAction,
  LatihanPaket,
  LatihanTopik,
  readGasStagingFromUrl,
  TkaPackage,
  TkaQuestion,
  TkaHasilItem,
  TkaSubmitResult,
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

export default function LatihanScreen({ mapel = "mtk" }: { mapel?: "mtk" | "bi" }) {
  return <AppShell audience="student" title="Latihan biasa"><LatihanContent mapel={mapel} /></AppShell>;
}

function LatihanContent({ mapel }: { mapel: "mtk" | "bi" }) {
  const MAPEL_LABEL = mapel === "bi" ? "Bahasa Indonesia" : "Matematika";
  const user = useSessionUser();
  const [fase, setFase] = useState<Fase>("pilih");
  const [topik, setTopik] = useState<LatihanTopik | null>(null);
  const [paket, setPaket] = useState<LatihanPaket | null>(null);
  const [jawaban, setJawaban] = useState<Jawaban>({});
  const [aktif, setAktif] = useState(0);
  const [hasil, setHasil] = useState<TkaSubmitResult | null>(null);
  const [tampilanHasil, setTampilanHasil] = useState<TampilanHasil>("ringkasan");
  const [bahasId, setBahasId] = useState<string | null>(null);
  const [busyTopik, setBusyTopik] = useState(false);
  const [busyPaket, setBusyPaket] = useState(false);
  const [busyKirim, setBusyKirim] = useState(false);
  const [error, setError] = useState("");
  const [networkError, setNetworkError] = useState(false);

  useEffect(() => {
    readGasStagingFromUrl();
    void muatTopik();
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

  async function mulaiLatihan(bab: string, subbab: string) {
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
        bab,
        subbab,
      });
      setPaket(response);
      setJawaban({});
      setAktif(0);
      setHasil(null);
      setTampilanHasil("ringkasan");
      setBahasId(null);
      setFase("mengerjakan");
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "NETWORK") {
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
      const response = await gasAction<TkaSubmitResult>("latihan.submit", {
        token,
        attemptId: paket.attemptId,
        jawaban: bangunPayloadJawaban({ questions: paket.questions } as TkaPackage, jawaban),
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

  function kembaliKePilih() {
    setPaket(null);
    setJawaban({});
    setAktif(0);
    setHasil(null);
    setTampilanHasil("ringkasan");
    setBahasId(null);
    setError("");
    setNetworkError(false);
    setFase("pilih");
  }

  function ulangiSubbab() {
    if (!paket) return;
    void mulaiLatihan(paket.bab, paket.subbab);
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
    // Kelompokkan sub-bab per bab, urutan sesuai jawaban server.
    const perBab: { bab: string; items: { subbab: string; jumlah: number }[] }[] = [];
    for (const item of topik?.topik ?? []) {
      const grup = perBab.find((g) => g.bab === item.bab);
      if (grup) grup.items.push({ subbab: item.subbab, jumlah: item.jumlah });
      else perBab.push({ bab: item.bab, items: [{ subbab: item.subbab, jumlah: item.jumlah }] });
    }

    return <div className="student-alignment tka-screen latihan-screen">
      <div className="content-toolbar">
        <Link href="/" className="back-link"><X size={18} /> Tutup</Link>
        <span className="pill-label">Latihan biasa</span>
      </div>

      <section className="quiz-card tka-start-card">
        <h2 className="tka-title">Latihan — {MAPEL_LABEL}</h2>
        <p className="latihan-pilih-desc">Pilih satu sub-bab. Setiap sub-bab berisi 20 soal. Kerjakan dulu sampai selesai, setelah dapat skor baru bisa bahas soal satu per satu.</p>

        {networkError && kartuInternet}
        {error && !networkError && <div className="notice" role="alert">{error}</div>}
        {busyTopik && !topik && <p className="tka-empty">Memuat daftar latihan…</p>}
        {!busyTopik && topik && topik.topik.length === 0 && <p className="tka-empty">Belum ada soal latihan.</p>}

        {perBab.map((grup) => <div key={grup.bab} className="latihan-topik-bab">
          <h3 className="latihan-topik-judul">{grup.bab}</h3>
          <div className="latihan-topik-list">
            {grup.items.map((item) => <button
              key={`${grup.bab}::${item.subbab}`}
              type="button"
              className="latihan-topik-btn"
              disabled={busyPaket}
              onClick={() => { void mulaiLatihan(grup.bab, item.subbab); }}
            >
              <span>{item.subbab}</span>
              <span className="latihan-topik-jumlah">{item.jumlah} soal</span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>)}
          </div>
        </div>)}
      </section>
    </div>;
  }

  // Fase MENGERJAKAN ------------------------------------------------------
  if (fase === "mengerjakan" && paket && pertanyaanAktif) {
    const progres = totalSoal > 0 ? (jumlahDijawab / totalSoal) * 100 : 0;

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
        <span className="pill-label">Latihan — {paket.bab} — {paket.subbab}</span>
      </div>

      <div className="tka-header">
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

    // Tampilan BAHAS — detail satu soal.
    if (tampilanHasil === "bahas" && soalBahas && soalBahas.h) {
      const { q, i, h } = soalBahas;
      return <div className="student-alignment tka-screen latihan-screen">
        <div className="content-toolbar">
          <button type="button" className="back-link" onClick={() => setBahasId(null)}><X size={18} /> Daftar soal</button>
          <span className="pill-label">Bahas soal — {paket.bab} — {paket.subbab}</span>
        </div>

        <section className="quiz-card latihan-bahas-card">
          <p className="eyebrow">SOAL {i + 1} DARI {totalSoal}</p>
          <p>
            <span className={`latihan-bahas-badge${h.benar ? " benar" : " salah"}`}>
              {h.benar ? "✓ Jawabanmu benar" : "✗ Jawabanmu salah"}
            </span>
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
          <span className="pill-label">Bahas soal — {paket.bab} — {paket.subbab}</span>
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
        <span className="pill-label">Latihan — {paket.bab} — {paket.subbab}</span>
      </div>

      <section className="quiz-card tka-hasil-card">
        <p className="eyebrow">LATIHAN SELESAI</p>
        <div className="tka-skor">{Math.round(hasil.skor * 10) / 10}</div>
        <p className="tka-skor-sub">Benar {hasil.benar} dari {hasil.total} soal</p>
        {hasil.benar === hasil.total && <p className="tka-empty">Semua benar — hebat, {displayName}!</p>}
        {error && <div className="notice" role="alert">{error}</div>}
      </section>

      <div className="tka-hasil-actions">
        <button type="button" className="button primary" onClick={() => setTampilanHasil("bahas")}>
          Bahas soal <ArrowRight size={18} />
        </button>
        <button type="button" className="button secondary" disabled={busyPaket} onClick={ulangiSubbab}>Ulangi sub-bab ini</button>
        <button type="button" className="button secondary" onClick={kembaliKePilih}>Pilih sub-bab lain</button>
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
      <button type="button" className="button primary" onClick={kembaliKePilih}>Pilih sub-bab</button>
    </div>
  </div>;
}

// Detail bahas satu soal: pertanyaan + opsi (statis) + jawaban murid +
// jawaban benar (kunci) + pembahasan. Tidak ada panggilan server di sini.
function BahasDetail({ q, h, jawaban, stimulus, mapel }: { q: TkaQuestion; h: TkaHasilItem; jawaban: unknown; stimulus: string; mapel: "mtk" | "bi" }) {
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
