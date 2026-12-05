"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/app-shell";
import {
  AnswerResult,
  gasAction,
  readGasStagingFromUrl,
  type LatihanK4Topik,
  type LatihanK4Bab,
  type LatihanK4Mode,
  type LatihanK4Paket,
  type LatihanK4Question,
} from "@/lib/api";
import { readSessionToken } from "@/lib/session";

type Jawaban = { correct: boolean; topicId: string };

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

  // Data player
  const [paket, setPaket] = useState<LatihanK4Paket | null>(null);
  const [soalIndex, setSoalIndex] = useState(0);
  const [jawaban, setJawaban] = useState<Record<string, Jawaban>>({});
  const [pendingSubmit, setPendingSubmit] = useState(false);
  const [feedback, setFeedback] = useState<AnswerResult | null>(null);
  const [muatUlang, setMuatUlang] = useState(0);
  const [choiceDraft, setChoiceDraft] = useState<number | null>(null);
  const [isianDraft, setIsianDraft] = useState("");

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
        // default: semua topik dicentang
        const init: Record<string, boolean> = {};
        for (const bab of data.bab) for (const t of bab.topik) init[t.topicId] = true;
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
      setSoalIndex(0);
      setJawaban({});
      setFeedback(null);
      setChoiceDraft(null);
      setIsianDraft("");
      setPhase({ kind: "player" });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gagal memuat paket";
      setPhase({ kind: "error", message: msg });
    }
  }, [topik, mode, checkedTopics, presetModes, token, subjectId, jumlah]);

  const soal: LatihanK4Question | null =
    paket && paket.questions.length > 0
      ? paket.questions[Math.min(soalIndex, paket.questions.length - 1)]
      : null;

  const submitSatuSoal = useCallback(
    async (q: LatihanK4Question) => {
      if (pendingSubmit || feedback) return;
      setPendingSubmit(true);
      if (q.type === "multiple-choice" && (choiceDraft === null || choiceDraft < 0)) {
        throw new Error("Pilih salah satu opsi dulu.");
      }
      try {
        const resp =
          q.type === "multiple-choice"
            ? await gasAction<{ ok: true } & AnswerResult>("answers.submit", {
                token,
                questionId: q.id,
                choice: choiceDraft ?? -1,
              })
            : await gasAction<{ ok: true } & AnswerResult>("answers.submit", {
                token,
                questionId: q.id,
                answer: isianDraft,
              });
        setFeedback(resp);
        setJawaban((prev) => ({
          ...prev,
          [q.id]: { correct: !!resp.correct, topicId: q.topicId },
        }));
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Gagal mengirim jawaban";
        setPhase({ kind: "error", message: msg });
      } finally {
        setPendingSubmit(false);
      }
    },
    [pendingSubmit, feedback, token, choiceDraft, isianDraft]
  );

  const lanjut = useCallback(() => {
    if (!paket) return;
    const next = soalIndex + 1;
    if (next >= paket.questions.length) {
      setPhase({ kind: "hasil" });
      return;
    }
    setSoalIndex(next);
    setFeedback(null);
    setChoiceDraft(null);
    setIsianDraft("");
  }, [paket, soalIndex]);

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
                onChange={() => setMode("per-bab")}
              />
              Per-bab (pilih topik)
            </label>
            {presetModes.map((m) => (
              <label key={m.id} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm ${mode === m.id ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-300"}`}>
                <input
                  type="radio"
                  name="mode"
                  className="mr-1 align-middle"
                  checked={mode === m.id}
                  onChange={() => setMode(m.id as PresetId)}
                />
                {m.label}
              </label>
            ))}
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
                              onChange={() => toggleTopic(t.topicId)}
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

        <div className="mt-4 flex items-center justify-between">
          <p className="text-xs text-slate-500">
            {allTopics.length} topik tersedia untuk mapel {subjectId}.
          </p>
          <button
            type="button"
            onClick={() => void startPaket()}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
          >
            Mulai latihan
          </button>
        </div>
      </main>
    );
  }

  if (phase.kind === "player" && paket && soal) {
    const sudahDijawab = feedback !== null;
    return (
      <main className="mx-auto max-w-3xl p-6">
        <header className="mb-3 flex items-center justify-between">
          <h1 className="text-lg font-semibold">
            Soal {soalIndex + 1} / {paket.questions.length}
          </h1>
          <span className="text-xs text-slate-500">
            {paket.kurang
              ? `Soal kurang: minta ${paket.jumlahDiminta}, dapat ${paket.jumlahDiberi}`
              : `Paket OK · ${paket.jumlahDiberi} soal`}
          </span>
        </header>

        <article className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="whitespace-pre-line text-sm text-slate-900">{soal.stem}</p>

          {soal.type === "multiple-choice" && soal.choices && (
            <ul className="mt-3 space-y-1">
              {soal.choices.map((c, i) => (
                <li key={i}>
                  <label
                    className={`flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm ${
                      choiceDraft === i
                        ? "border-emerald-600 bg-emerald-50"
                        : "border-slate-200"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`pilihan-${soal.id}`}
                      className="mt-0.5"
                      checked={choiceDraft === i}
                      disabled={sudahDijawab}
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
                value={isianDraft}
                disabled={sudahDijawab}
                onChange={(e) => setIsianDraft(e.target.value)}
                placeholder="Tulis jawabanmu"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          {!sudahDijawab && (
            <div className="mt-3">
              <button
                type="button"
                disabled={pendingSubmit}
                onClick={() => void submitSatuSoal(soal)}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {pendingSubmit ? "Mengirim…" : "Jawab"}
              </button>
            </div>
          )}

          {feedback && (
            <div
              className={`mt-3 rounded-md border p-3 text-sm ${
                feedback.correct
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                  : "border-rose-300 bg-rose-50 text-rose-900"
              }`}
            >
              <p className="font-semibold">
                {feedback.correct ? "Benar" : "Salah"}
              </p>
              {!feedback.correct && feedback.expectedAnswer !== undefined && (
                <p className="mt-1">
                  Jawaban yang diharapkan:{" "}
                  <span className="font-mono">{feedback.expectedAnswer}</span>
                </p>
              )}
              {feedback.explanation && (
                <p className="mt-1 whitespace-pre-line">{feedback.explanation}</p>
              )}
            </div>
          )}
        </article>

        <div className="mt-3 flex justify-end">
          <button
            type="button"
            disabled={!sudahDijawab}
            onClick={lanjut}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {soalIndex + 1 >= paket.questions.length ? "Lihat hasil" : "Lanjut"}
          </button>
        </div>
      </main>
    );
  }

  if (phase.kind === "hasil" && paket) {
    const total = paket.questions.length;
    const benar = paket.questions.filter((q) => jawaban[q.id]?.correct).length;

    // Breakdown per topicId, dihitung dari jawaban tersimpan
    const judulTopik = new Map<string, string>();
    if (topik) {
      for (const b of topik.bab) {
        for (const t of b.topik) judulTopik.set(t.topicId, t.title);
      }
    }
    const perTopic = new Map<string, { benar: number; total: number }>();
    for (const q of paket.questions) {
      const cur = perTopic.get(q.topicId) ?? { benar: 0, total: 0 };
      cur.total += 1;
      if (jawaban[q.id]?.correct) cur.benar += 1;
      perTopic.set(q.topicId, cur);
    }

    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="text-xl font-semibold">Hasil latihan</h1>
        <p className="mt-1 text-sm text-slate-600">
          Skor: <span className="font-semibold text-slate-900">{benar}</span> / {total}
        </p>

        <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Per topik</h2>
          <ul className="space-y-1 text-sm">
            {Array.from(perTopic.entries()).map(([topicId, s]) => (
              <li
                key={topicId}
                className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-2"
              >
                <span className="text-xs text-slate-700">{judulTopik.get(topicId) ?? topicId}</span>
                <span className="text-slate-700">
                  {s.benar} / {s.total}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Bahas</h2>
          <ol className="space-y-2 text-sm">
            {paket.questions.map((q, i) => {
              const j = jawaban[q.id];
              return (
                <li key={q.id} className="rounded-md bg-slate-50 px-3 py-2">
                  <p className="text-slate-800">
                    <span className="font-semibold">{i + 1}.</span> {q.stem}
                  </p>
                  <p className="mt-1 text-xs">
                    Status:{" "}
                    <span
                      className={
                        j?.correct ? "text-emerald-700" : "text-rose-700"
                      }
                    >
                      {j ? (j.correct ? "benar" : "salah") : "belum dijawab"}
                    </span>
                    {" · "}
                    Topik: <span className="font-mono">{q.topicId}</span>
                  </p>
                </li>
              );
            })}
          </ol>
        </section>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setPhase({ kind: "picker" })}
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
