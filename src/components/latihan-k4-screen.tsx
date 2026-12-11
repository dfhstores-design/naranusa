"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AppShell from "@/components/app-shell";
import {
  gasAction,
  ApiError,
  readGasStagingFromUrl,
  type AnswerRecorded,
  type LatihanK4Topik,
  type LatihanK4Bab,
  type LatihanK4Mode,
  type LatihanK4Paket,
  type LatihanK4Question,
  type LatihanKumpulK4Result,
} from "@/lib/api";
import { readSessionToken } from "@/lib/session";
import { Lock } from "lucide-react";

type Jawaban = { choice?: number; answer?: string; topicId: string };
type TampilanHasil = "ringkasan" | "bahas";

type Phase =
  | { kind: "loading-topik" }
  | { kind: "picker" }
  | { kind: "loading-paket" }
  | { kind: "player" }
  | { kind: "hasil" }
  | { kind: "error"; message: string };

const PRESET_IDS = ["uts-ganjil", "uas-ganjil", "uts-genap", "uas-genap"] as const;
type PresetId = (typeof PRESET_IDS)[number];

const JUMLAH_OPTIONS = [10, 15, 20] as const;
type Jumlah = (typeof JUMLAH_OPTIONS)[number];

const HURUF = ["A", "B", "C", "D"] as const;

function hurufDariIndex(index: number): string {
  return HURUF[index] ?? "?";
}

function formatTimer(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

function formatDurasi(detik: number | null): string {
  if (detik === null || detik < 0) return "—";
  if (detik < 60) return `${Math.round(detik)} dtk`;
  const mnt = Math.floor(detik / 60);
  const sisa = Math.round(detik % 60);
  return `${mnt} mnt ${sisa} dtk`;
}

function formatRataDetik(nilai: number | null): string {
  if (nilai === null) return "—";
  return `${nilai.toFixed(1)} dtk/soal`;
}

// Tanda pemahaman per topik (§3.5) — aturan FIX.
function tandaPemahaman(
  akurasi: number,
  rataTopik: number | null,
  rataPaket: number | null,
): string | null {
  if (rataTopik === null || rataPaket === null) return null;
  const lambat = rataTopik > rataPaket;
  if (akurasi >= 80) {
    if (lambat) return "Lambat tapi benar";
    return "Sudah lancar";
  }
  if (akurasi < 60) {
    if (lambat) return "Perlu latihan lagi";
    return "Cepat tapi banyak salah";
  }
  return null;
}

function labelAkurasi(akurasi: number): string | null {
  if (akurasi < 60) return "Perlu latihan lagi";
  if (akurasi >= 80) return "Sudah lancar";
  return null;
}

export default function LatihanK4Screen({ subjectId }: { subjectId: string }) {
  return (
    <AppShell audience="student" title="Latihan Kelas 4">
      <LatihanK4Content subjectId={subjectId} />
    </AppShell>
  );
}

function LatihanK4Content({ subjectId }: { subjectId: string }) {
  const [token, setToken] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "loading-topik" });
  const [topik, setTopik] = useState<LatihanK4Topik | null>(null);

  // Pilihan picker
  const [mode, setMode] = useState<"per-bab" | PresetId>("per-bab");
  const [checkedTopics, setCheckedTopics] = useState<Record<string, boolean>>({});
  const [jumlah, setJumlah] = useState<Jumlah>(10);
  const [switchFitur, setSwitchFitur] = useState<{
    custom: boolean;
    uts: boolean;
    uas: boolean;
    tka: boolean;
  }>({ custom: false, uts: false, uas: false, tka: false });

  // Status langganan K4 (gagal fetch = abaikan; server tetap penegak)
  const [langgananK4, setLanggananK4] = useState<{
    jenjang?: string;
    status?: string;
    premium?: boolean;
    trial_tersisa_hari?: number | null;
  } | null>(null);
  // Pesan kunci yang tampil di area picker
  const [lockMsg, setLockMsg] = useState("");

  const switchUntukPreset = useCallback(
    (id: PresetId): boolean => {
      return id.startsWith("uts-") ? switchFitur.uts : switchFitur.uas;
    },
    [switchFitur]
  );

  // Data player
  const [paket, setPaket] = useState<LatihanK4Paket | null>(null);
  const [soalIndex, setSoalIndex] = useState(0);
  const [jawaban, setJawaban] = useState<Record<string, Jawaban>>({});
  const [pendingSubmit, setPendingSubmit] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [muatUlang, setMuatUlang] = useState(0);
  const [choiceDraft, setChoiceDraft] = useState<number | null>(null);
  const [isianDraft, setIsianDraft] = useState("");
  // Soal yang sedang diubah (null = lihat mode normal / terkunci).
  const [ubahId, setUbahId] = useState<string | null>(null);

  // Waktu
  const [paketMulaiAt, setPaketMulaiAt] = useState<number | null>(null);
  const [dilihatPada, setDilihatPada] = useState<Record<string, number>>({});
  const [disimpanPada, setDisimpanPada] = useState<Record<string, number>>({});
  const [elapsedDetik, setElapsedDetik] = useState(0);

  // Hasil kumpul
  const [hasilKumpul, setHasilKumpul] = useState<LatihanKumpulK4Result | null>(null);
  const [bahasId, setBahasId] = useState<string | null>(null);
  const [tampilanHasil, setTampilanHasil] = useState<TampilanHasil>("ringkasan");
  const [busyKumpul, setBusyKumpul] = useState(false);
  const [kumpulError, setKumpulError] = useState("");

  const soalRef = useRef<LatihanK4Question | null>(null);

  // Muat topik ketika subjectId berubah
  useEffect(() => {
    readGasStagingFromUrl();
    const t = readSessionToken();
    if (!t) {
      setPhase({ kind: "error", message: "Silakan masuk dulu untuk mulai latihan." });
      return;
    }
    setToken(t);
    let abort = false;
    setPhase({ kind: "loading-topik" });
    gasAction<LatihanK4Topik>("latihan.getTopikK4", {
      token: t,
      subjectId,
    })
      .then((data) => {
        if (abort) return;
        setTopik(data);
        // default: hanya topik pertama dicentang (jalur gratis)
        const init: Record<string, boolean> = {};
        const firstTopicId = data.bab[0]?.topik[0]?.topicId;
        if (firstTopicId) init[firstTopicId] = true;
        setCheckedTopics(init);
        setPhase({ kind: "picker" });
      })
      .catch((err: unknown) => {
        if (abort) return;
        const msg = err instanceof Error ? err.message : "Gagal memuat topik";
        setPhase({ kind: "error", message: msg });
      });
    return () => {
      abort = true;
    };
  }, [subjectId, muatUlang]);

  // Muat status langganan (K4). Gagal = abaikan (tidak memblokir layar).
  useEffect(() => {
    if (!token) return;
    let abort = false;
    gasAction<{
      ok: boolean;
      username?: string;
      langganan?: Array<{
        jenjang: string;
        status?: string;
        premium?: boolean;
        trial_tersisa_hari?: number | null;
      }>;
      switch?: {
        custom?: boolean;
        uts?: boolean;
        uas?: boolean;
        tka?: boolean;
      };
    }>("langganan.status", { token })
      .then((data) => {
        if (abort) return;
        const k4 = (data?.langganan ?? []).find((x) => x.jenjang === "K4") ?? null;
        setLanggananK4(k4);
        setSwitchFitur({
          custom: !!data?.switch?.custom,
          uts: !!data?.switch?.uts,
          uas: !!data?.switch?.uas,
          tka: !!data?.switch?.tka,
        });
      })
      .catch(() => {
        if (abort) return;
        setLanggananK4(null);
        setSwitchFitur({ custom: false, uts: false, uas: false, tka: false });
      });
    return () => {
      abort = true;
    };
  }, [token]);

  // Timer count-up selama fase player
  useEffect(() => {
    if (phase.kind !== "player" || paketMulaiAt === null) return;
    const tick = () => setElapsedDetik(Math.max(0, Math.floor((Date.now() - paketMulaiAt) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [phase.kind, paketMulaiAt]);

  const presetModes = useMemo<LatihanK4Mode[]>(() => {
    if (!topik) return [];
    return topik.mode.filter((m) =>
      (PRESET_IDS as readonly string[]).includes(m.id)
    );
  }, [topik]);

  const allTopics = useMemo(() => {
    if (!topik) return [] as { bab: LatihanK4Bab; item: LatihanK4Topik["bab"][number]["topik"][number] }[];
    const out: { bab: LatihanK4Bab; item: LatihanK4Topik["bab"][number]["topik"][number] }[] = [];
    for (const bab of topik.bab) for (const item of bab.topik) out.push({ bab, item });
    return out;
  }, [topik]);

  const toggleTopic = (id: string) =>
    setCheckedTopics((prev) => ({ ...prev, [id]: !prev[id] }));

  const resetPaketState = useCallback(() => {
    setSoalIndex(0);
    setJawaban({});
    setChoiceDraft(null);
    setIsianDraft("");
    setUbahId(null);
    setSubmitError("");
    setDilihatPada({});
    setDisimpanPada({});
    setHasilKumpul(null);
    setBahasId(null);
    setTampilanHasil("ringkasan");
    setBusyKumpul(false);
    setKumpulError("");
    setElapsedDetik(0);
  }, []);

  const startPaket = useCallback(async () => {
    if (!topik) return;

    let topicIds: string[];
    let modeVal: string;
    if (mode === "per-bab") {
      topicIds = Object.entries(checkedTopics)
        .filter(([, v]) => v)
        .map(([k]) => k);
      if (topicIds.length === 0) {
        setPhase({ kind: "error", message: "Pilih minimal satu topik dulu." });
        return;
      }
      modeVal = ""; // per-bab
    } else {
      const preset = presetModes.find((m) => m.id === mode);
      if (!preset) {
        setPhase({ kind: "error", message: `Preset ${mode} tidak tersedia.` });
        return;
      }
      // Teruskan apa adanya, termasuk akhiran "~..." bila ada.
      topicIds = preset.topicIds;
      modeVal = preset.id;
    }

    // Gerbang tampilan: preset / campur >1 topik = berbayar.
    const st = langgananK4;
    const terkunciSekarang = !!st && !st.premium && st.status === "habis";
    const berbayar = mode !== "per-bab" || topicIds.length > 1;
    const fiturBerbayarAktif =
      mode === "per-bab" ? topicIds.length > 1 && switchFitur.custom : switchUntukPreset(mode);
    if (berbayar && terkunciSekarang && fiturBerbayarAktif) {
      setLockMsg(
        mode === "per-bab"
          ? "Latihan campur lebih dari satu topik adalah fitur berbayar. Pilih satu topik untuk latihan gratis, atau minta wali berlangganan."
          : "Fitur ini berbayar. Minta wali untuk berlangganan, ya."
      );
      return;
    }
    setLockMsg("");

    setPhase({ kind: "loading-paket" });
    try {
      const data = await gasAction<LatihanK4Paket>("latihan.getPaketK4", {
        token,
        subjectId,
        topicIds,
        jumlah,
        mode: modeVal,
      });
      setPaket(data);
      resetPaketState();
      setPaketMulaiAt(Date.now());
      setPhase({ kind: "player" });
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === "PREMIUM_REQUIRED") {
        setLockMsg(err.message || "Fitur ini berbayar. Minta wali untuk berlangganan, ya.");
        setPhase({ kind: "picker" });
        return;
      }
      const msg = err instanceof Error ? err.message : "Gagal memuat paket";
      setPhase({ kind: "error", message: msg });
    }
  }, [topik, mode, checkedTopics, presetModes, token, subjectId, jumlah, resetPaketState, langgananK4, switchFitur, switchUntukPreset]);

  const soal: LatihanK4Question | null =
    paket && paket.questions.length > 0
      ? paket.questions[Math.min(soalIndex, paket.questions.length - 1)]
      : null;

  soalRef.current = soal;

  // Catat dilihatPada saat soal pertama kali tampil
  useEffect(() => {
    if (phase.kind !== "player" || !soal) return;
    setDilihatPada((prev) => {
      if (prev[soal.id] !== undefined) return prev;
      return { ...prev, [soal.id]: Date.now() };
    });
  }, [phase.kind, soal]);

  const jumlahDijawab = useMemo(
    () => (paket ? paket.questions.filter((q) => jawaban[q.id] !== undefined).length : 0),
    [paket, jawaban],
  );

  const simpanJawaban = useCallback(
    async (q: LatihanK4Question) => {
      if (pendingSubmit) return;
      const val = q.type === "multiple-choice"
        ? choiceDraft !== null && choiceDraft >= 0
          ? choiceDraft
          : null
        : isianDraft.trim().length > 0
          ? isianDraft
          : null;
      if (val === null) {
        setSubmitError("Pilih jawaban atau isi teks dulu.");
        return;
      }
      setPendingSubmit(true);
      setSubmitError("");
      try {
        const payload =
          q.type === "multiple-choice"
            ? { token, questionId: q.id, choice: choiceDraft as number }
            : { token, questionId: q.id, answer: isianDraft };
        const resp = await gasAction<AnswerRecorded>("answers.submit", payload);
        if (!resp.ok || !resp.recorded) {
          throw new Error("Jawaban belum tercatat. Coba lagi.");
        }
        const now = Date.now();
        setJawaban((prev) => ({
          ...prev,
          [q.id]:
            q.type === "multiple-choice"
              ? { choice: choiceDraft as number, topicId: q.topicId }
              : { answer: isianDraft, topicId: q.topicId },
        }));
        setDisimpanPada((prev) => ({ ...prev, [q.id]: now }));
        setUbahId(null);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Gagal mengirim jawaban";
        setSubmitError(msg);
      } finally {
        setPendingSubmit(false);
      }
    },
    [pendingSubmit, token, choiceDraft, isianDraft],
  );

  const bukaUbah = useCallback(
    (q: LatihanK4Question) => {
      const j = jawaban[q.id];
      if (!j) return;
      setChoiceDraft(j.choice ?? null);
      setIsianDraft(j.answer ?? "");
      setUbahId(q.id);
      setSubmitError("");
    },
    [jawaban],
  );

  const pindahSoal = useCallback(
    (idx: number) => {
      if (!paket) return;
      const clamped = Math.max(0, Math.min(idx, paket.questions.length - 1));
      setSoalIndex(clamped);
      setUbahId(null);
      setSubmitError("");
      const nextQ = paket.questions[clamped];
      const existing = nextQ ? jawaban[nextQ.id] : undefined;
      setChoiceDraft(existing?.choice ?? null);
      setIsianDraft(existing?.answer ?? "");
    },
    [paket, jawaban],
  );

  const kumpulkan = useCallback(async () => {
    if (!paket || busyKumpul) return;
    const total = paket.questions.length;
    const belum = total - jumlahDijawab;
    const pesan = belum > 0
      ? `Masih ada ${belum} soal belum dijawab, akan dihitung salah. Kumpulkan?`
      : "Kumpulkan sekarang? Jawaban tidak bisa diubah lagi.";
    if (!window.confirm(pesan)) return;

    const questionIds = paket.questions.map((q) => q.id);
    const jawabanKirim: Record<string, number | string> = {};
    const waktu: Record<string, number> = {};
    for (const q of paket.questions) {
      const j = jawaban[q.id];
      if (!j) continue;
      if (q.type === "multiple-choice") {
        if (j.choice !== undefined) jawabanKirim[q.id] = j.choice;
      } else {
        if (j.answer !== undefined) jawabanKirim[q.id] = j.answer;
      }
      const d = dilihatPada[q.id];
      const s = disimpanPada[q.id];
      if (s !== undefined && d !== undefined) {
        waktu[q.id] = Math.max(0, Math.round((s - d) / 1000));
      }
    }
    const durasiDetik = paketMulaiAt !== null
      ? Math.max(0, Math.round((Date.now() - paketMulaiAt) / 1000))
      : 0;

    setBusyKumpul(true);
    setKumpulError("");
    try {
      const resp = await gasAction<LatihanKumpulK4Result>("latihan.kumpulK4", {
        token,
        subjectId,
        questionIds,
        jawaban: jawabanKirim,
        waktu,
        durasiDetik,
        mode: paket.mode,
        topicIds: paket.topicIds,
      });
      setHasilKumpul(resp);
      setTampilanHasil("ringkasan");
      setBahasId(null);
      setPhase({ kind: "hasil" });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Belum terkirim, coba lagi.";
      setKumpulError(msg);
    } finally {
      setBusyKumpul(false);
    }
  }, [paket, busyKumpul, jumlahDijawab, jawaban, dilihatPada, disimpanPada, paketMulaiAt, token, subjectId]);

  const keluar = useCallback(() => {
    if (!window.confirm("Keluar? Jawaban yang belum dikumpulkan akan hilang.")) return;
    setPaket(null);
    setPaketMulaiAt(null);
    resetPaketState();
    setPhase({ kind: "picker" });
  }, [resetPaketState]);

  const ulangDenganKonfigurasiSama = useCallback(() => {
    // Panggil getPaketK4 lagi dengan konfigurasi picker yang sama.
    setPhase({ kind: "loading-paket" });
    void startPaket();
  }, [startPaket]);

  // ================== RENDER ==================

  if (phase.kind === "loading-topik") {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <p className="text-sm text-slate-600">Memuat daftar topik…</p>
      </main>
    );
  }

  if (phase.kind === "error") {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="text-lg font-semibold text-rose-700">Terjadi kesalahan</h1>
        <p className="mt-2 text-sm text-slate-700">{phase.message}</p>
        <button
          type="button"
          onClick={() => {
            setTopik(null);
            setMuatUlang((n) => n + 1);
          }}
          className="mt-3 rounded-lg bg-slate-900 px-3 py-1.5 text-sm text-white"
        >
          Coba lagi
        </button>
      </main>
    );
  }

  if (phase.kind === "loading-paket") {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <p className="text-sm text-slate-600">Menyiapkan soal…</p>
      </main>
    );
  }

  if (phase.kind === "picker" && topik) {
    const stK4 = langgananK4;
    const terkunciPremium = !!stK4 && !stK4.premium && stK4.status === "habis";
    const trialTersedia = !!stK4 && !stK4.premium && stK4.status === "gratis";
    const jumlahDicentang = Object.values(checkedTopics).filter(Boolean).length;
    const berbayarSekarang = mode !== "per-bab" || jumlahDicentang > 1;
    const fiturBerbayarSekarang =
      mode === "per-bab"
        ? jumlahDicentang > 1 && switchFitur.custom
        : switchUntukPreset(mode);
    const tombolTerkunci = berbayarSekarang && terkunciPremium && fiturBerbayarSekarang;
    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="text-xl font-semibold">Latihan Kelas 4</h1>
        <p className="text-sm text-slate-600">Mapel: {subjectId}</p>

        <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Mode</h2>
          <div className="flex flex-wrap gap-2">
            <label className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm ${mode === "per-bab" ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-300"}`}>
              <input
                type="radio"
                name="mode"
                className="mr-1 align-middle"
                checked={mode === "per-bab"}
                onChange={() => {
                  setMode("per-bab");
                  setLockMsg("");
                }}
              />
              Per-bab (pilih topik)
            </label>
            {presetModes.map((m) => {
              const terkunciPreset = terkunciPremium && switchUntukPreset(m.id as PresetId);
              const trialPreset = trialTersedia && switchUntukPreset(m.id as PresetId);
              return (
                <label
                  key={m.id}
                  className={`rounded-lg border px-3 py-1.5 text-sm ${terkunciPreset ? "cursor-not-allowed border-slate-200 text-slate-400 opacity-60" : mode === m.id ? "cursor-pointer border-emerald-600 bg-emerald-50 text-emerald-800" : "cursor-pointer border-slate-300"}`}
                  onClick={() => {
                    if (terkunciPreset) {
                      setLockMsg("Fitur ini berbayar. Minta wali untuk berlangganan, ya.");
                    }
                  }}
                >
                  <input
                    type="radio"
                    name="mode"
                    className="mr-1 align-middle"
                    checked={mode === m.id}
                    disabled={terkunciPreset}
                    onChange={() => {
                      setMode(m.id as PresetId);
                      setLockMsg("");
                    }}
                  />
                  {terkunciPreset && <Lock className="mr-1 inline h-3 w-3 align-middle" aria-hidden="true" />}
                  {m.label}
                  {trialPreset && (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                      Trial 7 hari
                    </span>
                  )}
                </label>
              );
            })}
          </div>

          {mode === "per-bab" && (
            <div className="mt-4">
              <h3 className="mb-2 text-sm font-semibold text-slate-900">Topik</h3>
              <div className="space-y-3">
                {topik.bab.map((bab) => (
                  <div key={bab.chapter}>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {bab.bab}
                    </p>
                    <ul className="mt-1 space-y-1">
                      {bab.topik.map((t) => (
                        <li key={t.topicId}>
                          <label className="flex cursor-pointer items-start gap-2 rounded-md bg-slate-50 px-3 py-2 text-sm">
                            <input
                              type="checkbox"
                              checked={!!checkedTopics[t.topicId]}
                              onChange={() => {
                                toggleTopic(t.topicId);
                                setLockMsg("");
                              }}
                              className="mt-0.5"
                            />
                            <span>
                              <span className="font-medium text-slate-800">{t.title}</span>
                              <span className="ml-2 text-xs text-slate-500">
                                PG {t.jumlahPg} · Isian {t.jumlahIsian}
                              </span>
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Jumlah soal</h2>
          <div className="flex flex-wrap gap-2">
            {JUMLAH_OPTIONS.map((j) => (
              <label
                key={j}
                className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm ${jumlah === j ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-300"}`}
              >
                <input
                  type="radio"
                  name="jumlah"
                  className="mr-1 align-middle"
                  checked={jumlah === j}
                  onChange={() => setJumlah(j)}
                />
                {j}
              </label>
            ))}
          </div>
        </section>

        {lockMsg && (
          <div
            role="status"
            className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
          >
            {lockMsg}
          </div>
        )}

        <div className="mt-4 flex items-center justify-between">
          <p className="text-xs text-slate-500">
            {allTopics.length} topik tersedia untuk mapel {subjectId}.
          </p>
          <button
            type="button"
            onClick={() => void startPaket()}
            className={`inline-flex items-center gap-1 rounded-lg px-4 py-2 text-sm font-medium ${tombolTerkunci ? "cursor-not-allowed bg-slate-300 text-slate-500" : "bg-emerald-600 text-white hover:bg-emerald-700"}`}
          >
            {tombolTerkunci && <Lock className="h-4 w-4" aria-hidden="true" />}
            Mulai latihan
          </button>
        </div>
      </main>
    );
  }

  if (phase.kind === "player" && paket && soal) {
    const total = paket.questions.length;
    const sudahDisimpan = jawaban[soal.id] !== undefined;
    const sedangUbah = ubahId === soal.id;
    const terkunci = sudahDisimpan && !sedangUbah;
    const draftChoice = sedangUbah || !sudahDisimpan ? choiceDraft : (jawaban[soal.id]?.choice ?? null);
    const draftIsian = sedangUbah || !sudahDisimpan ? isianDraft : (jawaban[soal.id]?.answer ?? "");
    return (
      <main className="mx-auto max-w-3xl p-6">
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold">
              Soal {soalIndex + 1} / {total}
            </h1>
            <p className="text-xs text-slate-500">
              Terjawab {jumlahDijawab} / {total}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono text-sm text-slate-700" aria-live="polite">
              {formatTimer(elapsedDetik * 1000)}
            </span>
            <button
              type="button"
              onClick={keluar}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Keluar
            </button>
          </div>
        </header>

        <article className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="whitespace-pre-line text-sm text-slate-900">{soal.stem}</p>

          {soal.type === "multiple-choice" && soal.choices && (
            <ul className="mt-3 space-y-1">
              {soal.choices.map((c, i) => (
                <li key={i}>
                  <label
                    className={`flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm ${
                      draftChoice === i
                        ? "border-emerald-600 bg-emerald-50"
                        : "border-slate-200"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`pilihan-${soal.id}`}
                      className="mt-0.5"
                      checked={draftChoice === i}
                      disabled={terkunci || pendingSubmit}
                      onChange={() => setChoiceDraft(i)}
                    />
                    <span>{c}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}

          {soal.type === "isian" && (
            <div className="mt-3">
              <input
                type="text"
                value={draftIsian}
                disabled={terkunci || pendingSubmit}
                onChange={(e) => setIsianDraft(e.target.value)}
                placeholder="Tulis jawabanmu"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          {submitError && (
            <p className="mt-3 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {submitError}
            </p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            {terkunci ? (
              <button
                type="button"
                onClick={() => bukaUbah(soal)}
                className="rounded-lg border border-emerald-600 bg-white px-4 py-2 text-sm font-medium text-emerald-700"
              >
                Ubah jawaban
              </button>
            ) : (
              <button
                type="button"
                disabled={pendingSubmit}
                onClick={() => void simpanJawaban(soal)}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {pendingSubmit ? "Menyimpan…" : sedangUbah ? "Simpan perubahan" : "Simpan jawaban"}
              </button>
            )}
          </div>
        </article>

        <div className="mt-3 flex items-center justify-between">
          <button
            type="button"
            disabled={soalIndex <= 0}
            onClick={() => pindahSoal(soalIndex - 1)}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"
          >
            Sebelumnya
          </button>
          <button
            type="button"
            disabled={soalIndex >= total - 1}
            onClick={() => pindahSoal(soalIndex + 1)}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"
          >
            Berikutnya
          </button>
        </div>

        <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Nomor soal
          </h2>
          <div className="grid grid-cols-6 gap-2 sm:grid-cols-10">
            {paket.questions.map((q, i) => {
              const dijawab = jawaban[q.id] !== undefined;
              const aktif = i === soalIndex;
              const cls = [
                "h-9 w-full rounded-md border text-xs font-medium",
                aktif ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700",
                !aktif && dijawab ? "border-emerald-500 bg-emerald-50 text-emerald-800" : "",
              ].join(" ");
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => pindahSoal(i)}
                  className={cls}
                  aria-label={`Soal ${i + 1}${dijawab ? " (sudah dijawab)" : " (belum dijawab)"}`}
                  aria-current={aktif ? "true" : undefined}
                  data-dijawab={dijawab ? "dijawab" : "belum"}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          {kumpulError && (
            <p className="mt-3 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              Belum terkirim, coba lagi. ({kumpulError})
            </p>
          )}
          <button
            type="button"
            disabled={busyKumpul}
            onClick={() => void kumpulkan()}
            className="mt-3 w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {busyKumpul ? "Mengumpulkan…" : "Kumpulkan jawaban"}
          </button>
        </section>
      </main>
    );
  }

  if (phase.kind === "hasil" && paket && hasilKumpul) {
    const judulTopik = new Map<string, string>();
    if (topik) {
      for (const b of topik.bab) {
        for (const t of b.topik) judulTopik.set(t.topicId, t.title);
      }
    }

    const soalById = new Map(paket.questions.map((q) => [q.id, q]));
    const urutanHasil = paket.questions
      .map((q) => hasilKumpul.hasil.find((h) => h.id === q.id))
      .filter((h): h is LatihanKumpulK4Result["hasil"][number] => !!h);

    const perhatian = (() => {
      const jawabSalah = urutanHasil
        .map((h, idx) => ({ h, nomor: paket.questions.findIndex((q) => q.id === h.id) + 1, idx }))
        .filter((x) => !x.h.benar && x.h.jawabanmu !== null && x.h.detik !== null);
      const lambat = [...jawabSalah]
        .sort((a, b) => (b.h.detik ?? 0) - (a.h.detik ?? 0))
        .slice(0, 2);
      const cepat = [...jawabSalah]
        .sort((a, b) => (a.h.detik ?? 0) - (b.h.detik ?? 0))
        .slice(0, 1);
      const gabung: typeof jawabSalah = [];
      for (const item of [...lambat, ...cepat]) {
        if (!gabung.find((g) => g.h.id === item.h.id)) gabung.push(item);
        if (gabung.length >= 3) break;
      }
      return gabung;
    })();

    const pg = hasilKumpul.perJenis.pg;
    const isian = hasilKumpul.perJenis.isian;
    const akurasiIsian = isian.total > 0 ? (isian.benar / isian.total) * 100 : null;
    const akurasiPg = pg.total > 0 ? (pg.benar / pg.total) * 100 : null;
    const catatanIsian = akurasiIsian !== null && akurasiPg !== null && akurasiPg - akurasiIsian >= 20;

    if (tampilanHasil === "bahas") {
      const detailId = bahasId ?? urutanHasil[0]?.id ?? null;
      const detail = detailId ? urutanHasil.find((h) => h.id === detailId) ?? null : null;
      const detailQ = detailId ? soalById.get(detailId) ?? null : null;
      const detailNomor = detailId ? paket.questions.findIndex((q) => q.id === detailId) + 1 : 0;
      const idxDetail = urutanHasil.findIndex((h) => h.id === detailId);
      return (
        <main className="mx-auto max-w-3xl p-6">
          <h1 className="text-xl font-semibold">Bahas soal</h1>
          <p className="mt-1 text-sm text-slate-600">
            Skor: <span className="font-semibold text-slate-900">{hasilKumpul.benar}</span> / {hasilKumpul.total}
            {" · "}
            {hasilKumpul.skor.toFixed(1)}%
          </p>

          <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Daftar soal</h2>
            <div className="grid grid-cols-6 gap-2 sm:grid-cols-10">
              {urutanHasil.map((h) => {
                const nomor = paket.questions.findIndex((q) => q.id === h.id) + 1;
                const aktif = h.id === detailId;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setBahasId(h.id)}
                    className={`flex h-12 w-full flex-col items-center justify-center rounded-md border text-xs ${
                      aktif ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700"
                    }`}
                    aria-label={`Soal ${nomor}, ${h.benar ? "benar" : "salah"}`}
                  >
                    <span className="font-semibold">
                      {nomor} {h.benar ? "✓" : "✗"}
                    </span>
                    <span className="text-[10px] opacity-80">{h.detik !== null ? `${h.detik} dtk` : "—"}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {detail && detailQ && (
            <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Soal {detailNomor} · {detail.benar ? "Benar" : "Belum tepat"}
                {detail.detik !== null ? ` · ${detail.detik} dtk` : ""}
              </p>
              <p className="mt-2 whitespace-pre-line text-sm text-slate-900">{detailQ.stem}</p>

              {detailQ.type === "multiple-choice" && detailQ.choices && (
                <ul className="mt-3 space-y-1">
                  {detailQ.choices.map((c, i) => {
                    const huruf = hurufDariIndex(i);
                    const isKunci = detail.kunci === huruf;
                    const isJawabanmu = detail.jawabanmu === huruf;
                    return (
                      <li
                        key={i}
                        className={`rounded-md border px-3 py-2 text-sm ${
                          isKunci ? "border-emerald-500 bg-emerald-50" : isJawabanmu ? "border-rose-400 bg-rose-50" : "border-slate-200"
                        }`}
                      >
                        <span className="mr-2 font-mono text-xs text-slate-500">{huruf}</span>
                        <span>{c}</span>
                        {isKunci && <span className="ml-2 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">Kunci</span>}
                        {isJawabanmu && <span className="ml-2 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">Jawabanmu</span>}
                      </li>
                    );
                  })}
                </ul>
              )}

              {detailQ.type === "isian" && (
                <div className="mt-3 space-y-2 text-sm">
                  <p>
                    Jawabanmu:{" "}
                    <span className={detail.jawabanmu === null ? "text-slate-500" : "font-medium text-slate-900"}>
                      {detail.jawabanmu ?? "belum dijawab"}
                    </span>
                  </p>
                  <p>
                    Kunci: <span className="font-medium text-emerald-800">{detail.kunci}</span>
                  </p>
                </div>
              )}

              {detail.pembahasan && (
                <div className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-800">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Pembahasan</p>
                  <p className="mt-1 whitespace-pre-line">{detail.pembahasan}</p>
                </div>
              )}

              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={idxDetail <= 0}
                  onClick={() => setBahasId(urutanHasil[idxDetail - 1]?.id ?? null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 disabled:opacity-50"
                >
                  Soal sebelumnya
                </button>
                <button
                  type="button"
                  disabled={idxDetail >= urutanHasil.length - 1}
                  onClick={() => setBahasId(urutanHasil[idxDetail + 1]?.id ?? null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 disabled:opacity-50"
                >
                  Soal sesudahnya
                </button>
              </div>
              <button
                type="button"
                onClick={() => setTampilanHasil("ringkasan")}
                className="mt-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"
              >
                Kembali ke daftar soal
              </button>
            </section>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => { setPaket(null); setPaketMulaiAt(null); setPhase({ kind: "picker" }); }}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Pilih latihan lain
            </button>
            <button
              type="button"
              onClick={ulangDenganKonfigurasiSama}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
            >
              Latihan lagi
            </button>
          </div>
        </main>
      );
    }

    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="text-xl font-semibold">Hasil latihan</h1>
        <p className="mt-1 text-sm text-slate-600">
          Skor: <span className="font-semibold text-slate-900">{hasilKumpul.benar}</span> / {hasilKumpul.total}
          {" · "}
          {hasilKumpul.skor.toFixed(1)}%
        </p>

        <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Ringkasan waktu</h2>
          <ul className="space-y-1 text-sm text-slate-700">
            <li>Durasi paket: <span className="font-medium">{formatDurasi(hasilKumpul.durasiDetik)}</span></li>
            <li>Rata-rata: <span className="font-medium">{formatRataDetik(hasilKumpul.rataDetikPerSoal)}</span></li>
          </ul>
        </section>

        <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Per topik</h2>
          <ul className="space-y-2 text-sm">
            {hasilKumpul.perTopik.map((pt) => {
              const akurasi = pt.total > 0 ? (pt.benar / pt.total) * 100 : 0;
              const tanda = tandaPemahaman(akurasi, pt.rataDetikPerSoal, hasilKumpul.rataDetikPerSoal) ?? labelAkurasi(akurasi);
              return (
                <li key={pt.topicId} className="rounded-md bg-slate-50 px-3 py-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-700">{pt.title || judulTopik.get(pt.topicId) || pt.topicId}</span>
                    <span className="text-slate-700">{pt.benar} / {pt.total} · {akurasi.toFixed(0)}%</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
                    <span>{formatRataDetik(pt.rataDetikPerSoal)}</span>
                    {tanda && <span className="rounded bg-white px-2 py-0.5 font-medium text-slate-700">{tanda}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Jenis soal</h2>
          <ul className="space-y-1 text-sm text-slate-700">
            <li>Pilihan ganda: <span className="font-medium">{pg.benar} / {pg.total}</span></li>
            <li>Isian: <span className="font-medium">{isian.benar} / {isian.total}</span></li>
          </ul>
          {catatanIsian && (
            <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Isianmu masih perlu latihan — isian mengukur pemahaman, bukan hafalan.
            </p>
          )}
        </section>

        {perhatian.length > 0 && (
          <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="mb-2 text-sm font-semibold text-slate-900">Paling butuh perhatian</h2>
            <ul className="space-y-1 text-sm text-slate-700">
              {perhatian.map(({ h, nomor }) => (
                <li key={h.id}>
                  Soal {nomor} — dijawab {h.detik ?? 0} detik, belum tepat
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() => { setBahasId(urutanHasil[0]?.id ?? null); setTampilanHasil("bahas"); }}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
          >
            Bahas soal
          </button>
          <button
            type="button"
            onClick={() => { setPaket(null); setPaketMulaiAt(null); setPhase({ kind: "picker" }); }}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
          >
            Pilih latihan lain
          </button>
          <button
            type="button"
            onClick={ulangDenganKonfigurasiSama}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
          >
            Latihan lagi
          </button>
        </div>
      </main>
    );
  }

  return null;
}
