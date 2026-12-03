"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BadgeCheck, BookOpen, Check, Flag, Globe2, Heart, Star, X } from "lucide-react";
import AppShell, { useSessionUser } from "@/components/app-shell";
import NaraMascot from "@/components/nara-mascot";
import { CharacterArt } from "@/components/character-art";
import { SceneBanner } from "@/components/scene-banner";
import { subjects, topics, sourcesByIds } from "@/content/curriculum";
import { AnswerResult, gasAction, PublicQuestion, PublicTopic } from "@/lib/api";
import { getTopicsCached } from "@/lib/catalog-cache";
import { readSessionToken } from "@/lib/session";
import "@/components/student-alignment.css";
import "@/components/mockup.css";

type QuestionListResponse = { ok: true; questions: PublicQuestion[]; sudahBenar: string[] };
type QuizMode = "topic" | "misi" | "ujian" | "cepat";
type Cluster = "erlangga" | "bebas";
type JumlahSoal = 10 | 15 | 20;

// Soal isian ditandai dengan `type === 'isian'` dari server (tanpa choices).
function isIsian(question: PublicQuestion): boolean {
  return question.type === "isian";
}

// Rotasi: acak Fisher–Yates, dipakai untuk urutan soal dan posisi jawaban.
function shuffled<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export default function QuizScreen() {
  return <AppShell audience="student" title="Latihan soal"><QuizContent /></AppShell>;
}

function QuizContent() {
  const user = useSessionUser();
  const [topicId, setTopicId] = useState("");
  const [mode, setMode] = useState<QuizMode>("topic");
  const [questions, setQuestions] = useState<PublicQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<number | null>(null);
  const [answerText, setAnswerText] = useState("");
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [busy, setBusy] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [marked, setMarked] = useState<Set<string>>(() => new Set());
  const [markBusy, setMarkBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [correctCount, setCorrectCount] = useState(0);
  const [choiceOrders, setChoiceOrders] = useState<Record<string, number[]>>({});
  const [totalCount, setTotalCount] = useState(0);
  const [sourceTopic, setSourceTopic] = useState<PublicTopic | null>(null);
  const [sourceReady, setSourceReady] = useState(false);
  const [sourceChoice, setSourceChoice] = useState<Cluster | null>(null);
  const [sourceStarted, setSourceStarted] = useState(false);
  const [jumlahSoal, setJumlahSoal] = useState<JumlahSoal>(10);
  // Jumlah isian target vs aktual sesi (untuk catatan jujur di UI mode topik).
  const [isianTarget, setIsianTarget] = useState(0);
  const [isianAktual, setIsianAktual] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedTopic = params.get("topicId");
    const requestedMode = params.get("mode");
    const nextMode: QuizMode = requestedTopic ? "topic" : requestedMode === "misi" || requestedMode === "ujian" || requestedMode === "cepat" ? requestedMode : "topic";
    setMode(nextMode);
    setTopicId(requestedTopic || (nextMode === "topic" ? topics[0]?.id || "" : ""));
    setSourceStarted(nextMode !== "topic");
  }, []);

  useEffect(() => {
    if (mode !== "topic" || !topicId) return;
    let active = true;
    const token = readSessionToken();
    const localTopic = topics.find((item) => item.id === topicId);
    if (!token || !localTopic) {
      setSourceTopic(null);
      setSourceReady(true);
      setError(localTopic ? "Sesi belajar tidak ditemukan. Masuk kembali, ya." : "Topik ini tidak ditemukan.");
      return;
    }
    setSourceReady(false);
    setBusy(true);
    setSourceStarted(false);
    setSourceTopic(null);
    setSourceChoice(null);
    setQuestions([]);
    setError("");
    getTopicsCached(token, localTopic.subjectId)
      .then((topics) => {
        if (!active) return;
        const current = topics.find((item) => item.id === topicId);
        if (!current) throw new Error("Topik belum tersedia dari server.");
        if (typeof current.soalErlangga !== "number" || typeof current.soalBebas !== "number") throw new Error("Jumlah soal belum tersedia dari server. Coba lagi, ya.");
        setSourceTopic(current);
        const erlanggaCount = current.soalErlangga ?? 0;
        const freeCount = current.soalBebas ?? 0;
        setSourceChoice(erlanggaCount > 0 ? "erlangga" : freeCount > 0 ? "bebas" : null);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Belum bisa memuat pilihan sumber.");
      })
      .finally(() => { if (active) { setSourceReady(true); setBusy(false); } });
    return () => { active = false; };
  }, [mode, topicId]);

  useEffect(() => {
    if (mode === "topic" && (!topicId || !sourceStarted || !sourceChoice)) return;
    let active = true;
    const token = readSessionToken();
    if (!token) return;
    setBusy(true);
    setError("");
    const topicIds = mode === "topic" ? [topicId] : subjects.map((subject) => topics.find((topic) => topic.subjectId === subject.id)?.id).filter((id): id is string => !!id);
    Promise.all(topicIds.map((id) => gasAction<QuestionListResponse>("questions.forTopic", {
      token,
      topicId: id,
      ...(mode === "topic" && sourceChoice ? { cluster: sourceChoice } : {}),
    })))
      .then((responses) => {
        if (!active) return;
        // Rotasi: acak urutan soal tiap sesi (per topik dulu, supaya mode
        // misi/ujian/cepat juga mengambil soal acak, bukan soal pertama terus).
        const lists = responses.map((response) => shuffled(response.questions));
        let merged = lists.flat();
        let targetIsian = 0;
        let adaIsian = 0;
        if (mode === "topic") {
          // Susun sesi topik: pisahkan isian & PG, singkirkan soal sudah benar
          // (bila pool segar kurang, lengkapi dari soal sudah benar terlawas).
          const sudahBenar = responses[0]?.sudahBenar ?? [];
          const sudahBenarSet = new Set(sudahBenar);
          const fresh = merged.filter((item) => !sudahBenarSet.has(item.id));
          const benarPool = merged.filter((item) => sudahBenarSet.has(item.id));
          // Lengkapi dari soal sudah benar mengikuti urutan respons server
          // (paling lama dulu) hanya bila pool segar belum cukup.
          const orderBenar = sudahBenar
            .map((id) => benarPool.find((item) => item.id === id))
            .filter((item): item is PublicQuestion => !!item);
          const pool = [...fresh, ...(fresh.length < jumlahSoal ? orderBenar : [])];
          targetIsian = Math.min(Math.floor(jumlahSoal / 3), 5);
          const isianPool = shuffled(pool.filter((item) => isIsian(item)));
          const pgPool = shuffled(pool.filter((item) => !isIsian(item)));
          const isianAmbil = isianPool.slice(0, targetIsian);
          const sisaSlot = Math.max(jumlahSoal - isianAmbil.length, 0);
          const pgAmbil = pgPool.slice(0, sisaSlot);
          // Backfill: bila PG habis dan slot masih tersisa, isi dari sisa pool
          // isian (lanjutkan slice dari posisi target) sampai jumlahSoal atau
          // isianPool habis. Bisa membuat jumlah isian melebihi target — itu
          // disengaja; catatan isian hanya tampil bila isianAktual < isianTarget.
          const kekurangan = jumlahSoal - isianAmbil.length - pgAmbil.length;
          const isianTambahan = kekurangan > 0 ? isianPool.slice(isianAmbil.length, isianAmbil.length + kekurangan) : [];
          const sesi = shuffled([...isianAmbil, ...isianTambahan, ...pgAmbil]);
          adaIsian = isianAmbil.length + isianTambahan.length;
          merged = sesi;
        }
        if (mode === "misi") merged = lists.map((list) => list[0]).filter((item): item is PublicQuestion => !!item);
        if (mode === "ujian") merged = lists.flatMap((list) => list.slice(0, 2));
        if (mode === "cepat") merged = lists.map((list) => list[0]).filter((item): item is PublicQuestion => !!item).slice(0, 1);
        // Rotasi: acak posisi jawaban A–D tiap soal PG, sekali per sesi.
        // Soal isian tidak punya pilihan jawaban, jadi tidak dibuatkan urutan.
        const orders: Record<string, number[]> = {};
        merged.forEach((item) => { if (!isIsian(item)) orders[item.id] = shuffled([0, 1, 2, 3]); });
        setChoiceOrders(orders);
        setIsianTarget(targetIsian);
        setIsianAktual(adaIsian);
        setTotalCount(merged.length);
        setQuestions(merged);
        setIndex(0);
        setChoice(null);
        setAnswerText("");
        setResult(null);
        if (merged.length === 0) setError("Belum ada soal untuk latihan ini. Pilih sumber atau topik lain, ya.");
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Belum bisa memuat soal. Coba lagi.");
      })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [mode, topicId, sourceChoice, sourceStarted, jumlahSoal]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const current = questions[index];
  const topic = current
    ? topics.find((item) => item.id === current.topicId) || (sourceTopic?.id === current.topicId ? sourceTopic : null)
    : sourceTopic || (topicId ? topics.find((item) => item.id === topicId) : null);
  const subject = current ? subjects.find((item) => item.id === current.subjectId) : topic ? subjects.find((item) => item.id === topic.subjectId) : null;
  const sourceLinks = useMemo(() => current ? sourcesByIds(current.sourceIds) : [], [current]);
  const isMarked = current ? marked.has(current.id) : false;
  const currentIsIsian = current ? isIsian(current) : false;
  // Urutan tampil jawaban soal ini (permutasi indeks asli), dibuat sekali
  // per sesi supaya posisi jawaban benar tidak berubah antar percobaan.
  // Hanya berlaku untuk soal PG; soal isian tidak mengakses choices.
  const displayOrder = current && !currentIsIsian ? choiceOrders[current.id] ?? [0, 1, 2, 3] : [0, 1, 2, 3];
  const label = mode === "misi" ? "Tantangan harian" : mode === "ujian" ? "Ujian mini" : mode === "cepat" ? "Mode cepat" : "Latihan topik";
  const sameSubjectTopics = topic ? topics.filter((item) => item.subjectId === topic.subjectId) : [];
  const nextTopic = topic ? sameSubjectTopics[sameSubjectTopics.findIndex((item) => item.id === topic.id) + 1] : undefined;
  const erlanggaCount = sourceTopic?.soalErlangga ?? 0;
  const freeCount = sourceTopic?.soalBebas ?? 0;
  const canSubmit = currentIsIsian ? answerText.trim().length > 0 : choice !== null;
  // Catatan jujur: sesi lebih pendek dari pilihan karena pool total < jumlahSoal
  // (backfill pun tidak cukup). Hanya berlaku di mode topik.
  const sesiLebihPendek = mode === "topic" && questions.length > 0 && questions.length < jumlahSoal;

  async function submitAnswer() {
    if (!current || result || submitting) return;
    const token = readSessionToken();
    if (!token) return;
    if (currentIsIsian) {
      // Server yang trim + validasi; client cukup menolak submit kosong.
      if (!answerText.trim()) return;
    } else if (choice === null) {
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      let answer: { ok: true } & AnswerResult;
      if (currentIsIsian) {
        // Isian: kirim teks apa adanya; server menilai + mengirim expectedAnswer.
        answer = await gasAction<{ ok: true } & AnswerResult>("answers.submit", { token, questionId: current.id, answer: answerText });
      } else {
        // PG: kirim indeks ASLI jawaban (server menilai berdasarkan answerIndex
        // di Sheet), bukan posisi tampil setelah jawaban diacak.
        const order = choiceOrders[current.id] ?? [0, 1, 2, 3];
        answer = await gasAction<{ ok: true } & AnswerResult>("answers.submit", { token, questionId: current.id, choice: order[choice as number] });
      }
      setResult(answer);
      // Skor: tiap soal muncul 1x, jadi benar = benar percobaan pertama.
      if (answer.correct) setCorrectCount((count) => count + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Jawaban belum terkirim. Coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleDifficult() {
    if (!current || markBusy) return;
    const token = readSessionToken();
    if (!token) return;
    setMarkBusy(true);
    setError("");
    try {
      await gasAction<{ ok: true }>(isMarked ? "tandai.hapus" : "tandai.tambah", { token, questionId: current.id });
      setMarked((before) => {
        const next = new Set(before);
        if (isMarked) next.delete(current.id); else next.add(current.id);
        return next;
      });
      setToast(isMarked ? "Tanda soal sulit dibatalkan." : "Ditandai — guru akan bahas di kelas");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Tanda belum tersimpan. Coba lagi.");
    } finally {
      setMarkBusy(false);
    }
  }

  function nextQuestion() {
    setIndex((value) => value + 1);
    setChoice(null);
    setAnswerText("");
    setResult(null);
    setError("");
  }

  return <div className="student-alignment student-quiz">
    <div className="content-toolbar"><Link href={topic ? `/mapel/${topic.subjectId}` : "/"} className="back-link"><X size={18} /> Tutup</Link><span className="pill-label">{label}</span></div>

    {mode === "topic" && !sourceStarted && <section className="source-picker" aria-labelledby="source-picker-title">
      <h2 id="source-picker-title">Mulai Latihan</h2>
      <p>Pilih dulu soalmu mau dari mana. Keduanya bisa dimainkan — yang dari buku Erlangga mengikuti bab di bukumu.</p>
      {!sourceReady && <div className="empty-state" role="status"><div className="mini-spinner" />Memuat pilihan sumber…</div>}
      {error && sourceReady && <div className="notice" role="alert">{error} <button className="text-button" onClick={() => window.location.reload()}>Coba lagi</button></div>}
      {sourceReady && sourceTopic && <>
        <div className="source-options" role="radiogroup" aria-label="Pilih sumber latihan">
          <button type="button" role="radio" aria-checked={sourceChoice === "erlangga"} disabled={erlanggaCount < 1 || busy} className={`source-option${sourceChoice === "erlangga" ? " selected" : ""}`} onClick={() => setSourceChoice("erlangga")}>
            <span className="source-option-head"><span className="source-option-icon"><BookOpen size={23} /></span><strong>Latihan buku Erlangga</strong><span className="source-option-check">{sourceChoice === "erlangga" && <Check size={15} />}</span></span>
            <span className="source-option-description">Soal yang mengikuti bab di buku Erlangga.</span>
            {erlanggaCount > 0 ? <span className="source-count warning">{sourceTopic?.title || "Topik"} · {erlanggaCount} soal</span> : <span className="source-empty">Belum ada soal</span>}
          </button>
          <button type="button" role="radio" aria-checked={sourceChoice === "bebas"} disabled={freeCount < 1 || busy} className={`source-option${sourceChoice === "bebas" ? " selected" : ""}`} onClick={() => setSourceChoice("bebas")}>
            <span className="source-option-head"><span className="source-option-icon"><Globe2 size={23} /></span><strong>Latihan dari sumber bebas</strong><span className="source-option-check">{sourceChoice === "bebas" && <Check size={15} />}</span></span>
            <span className="source-option-description">Kumpulan soal latihan dari berbagai sumber bebas.</span>
            {freeCount > 0 ? <span className="source-count">{sourceTopic?.title || "Topik"} · {freeCount} soal</span> : <span className="source-empty">Belum ada soal</span>}
          </button>
        </div>
        <div className="source-options" role="radiogroup" aria-label="Pilih jumlah soal">
          {([10, 15, 20] as JumlahSoal[]).map((jumlah) => <button key={jumlah} type="button" role="radio" aria-checked={jumlahSoal === jumlah} disabled={busy} className={`source-option${jumlahSoal === jumlah ? " selected" : ""}`} onClick={() => setJumlahSoal(jumlah)}>
            <span className="source-option-head"><strong>{jumlah} soal</strong><span className="source-option-check">{jumlahSoal === jumlah && <Check size={15} />}</span></span>
          </button>)}
        </div>
        <button type="button" className="button primary source-start" disabled={!sourceChoice || busy} onClick={() => { setError(""); setSourceStarted(true); }}>Mulai Latihan <ArrowRight size={18} /></button>
      </>}
    </section>}

    {mode !== "topic" && busy && <div className="message-card inline-loading"><div className="mini-spinner" /><p>Menyiapkan soal dari server…</p></div>}
    {mode === "topic" && sourceStarted && busy && <div className="message-card inline-loading"><div className="mini-spinner" /><p>Menyiapkan soal dari server…</p></div>}
    {!busy && error && questions.length === 0 && sourceStarted && <div className="message-card"><div className="mascot-disc"><NaraMascot small /></div><p>{error}</p>{mode === "topic" ? <button className="button secondary" onClick={() => { setError(""); setSourceStarted(false); }}>Pilih sumber lain</button> : <button className="button secondary" onClick={() => window.location.reload()}>Coba lagi</button>}</div>}
    {!busy && current && subject && topic && <section className="quiz-card">
      {sesiLebihPendek && <p className="notice" role="status">{`Kamu memilih ${jumlahSoal} soal, tapi topik ini baru punya ${questions.length} soal, jadi sesi ini ada ${questions.length} soal.`}</p>}
      {mode === "topic" && isianTarget > 0 && isianAktual < isianTarget && <p className="notice" role="status">{isianAktual === 0
        ? `Sesi ini tanpa soal isian karena topik ini belum punya soal isian.`
        : `Topik ini baru punya ${isianAktual} soal isian, jadi sesi ini ada ${isianAktual} soal isian.`}</p>}
      <div className="quiz-topline"><div className="quiz-subject"><span className="subject-icon" style={{ color: subject.color, background: subject.tint }}>{subject.icon}</span><div><strong>{subject.name} • {topic.title}</strong></div></div><div className="quiz-topline-right"><span className="quiz-stars-chip"><Star size={15} fill="currentColor" />+10</span><span className="question-counter">{index + 1} / {questions.length}</span></div></div>
      <div className="quiz-progress"><span style={{ width: `${((index + (result ? 1 : 0)) / questions.length) * 100}%`, background: subject.color }} /></div>
      <div className="quiz-difficult-row"><button className={`flag-button ${isMarked ? "marked" : ""}`} onClick={toggleDifficult} disabled={markBusy} aria-pressed={isMarked}><Flag size={18} fill={isMarked ? "currentColor" : "none"} />{isMarked ? "Soal ditandai sulit" : "Soal ini susah"}</button><span>Guru bisa melihat soal yang ditandai</span></div>
      <h2 className="question-text">{current.stem}</h2>
      {currentIsIsian
        ? <div className="answer-text-field">
            <label className="answer-text-label" htmlFor={`answer-${current.id}`}>Tulis jawabanmu</label>
            <input
              id={`answer-${current.id}`}
              className="answer-text-input"
              type="text"
              maxLength={200}
              placeholder="Tulis jawabanmu di sini"
              value={answerText}
              disabled={!!result || submitting}
              onChange={(event) => setAnswerText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void submitAnswer();
                }
              }}
              autoComplete="off"
            />
          </div>
        : <div className="answer-options" role="radiogroup" aria-label="Pilih satu jawaban">
            {displayOrder.map((originalIndex, optionIndex) => {
              const text = (current.choices ?? [])[originalIndex];
              const selected = choice === optionIndex;
              const incorrectSelection = result && selected && !result.correct;
              return <button className={`answer-choice no-bullet ${selected ? "selected" : ""} ${result && result.correct && selected ? "is-correct" : ""} ${incorrectSelection ? "is-wrong" : ""}`} key={`${current.id}-${originalIndex}`} role="radio" aria-checked={selected} disabled={!!result} onClick={() => setChoice(optionIndex)}>
                <span>{text}</span>{result && result.correct && selected && <Check size={21} className="choice-check" />}{incorrectSelection && <X size={21} className="choice-check" />}
              </button>;
            })}
          </div>}
      {error && questions.length > 0 && <p className="notice" role="status">{error}</p>}
      {result && <div className={`answer-result ${result.correct ? "success" : "try-again"}`} role="status">
        <span className="result-icon">{result.correct ? <Check size={21} /> : <Heart size={21} />}</span><div><strong>{result.correct ? "Hebat, jawabanmu benar!" : "Belum tepat, yuk belajar lagi."}</strong><p>{result.explanation}</p>{!result.correct && result.expectedAnswer !== undefined && <p className="answer-expected">Jawaban yang diharapkan: {result.expectedAnswer}</p>}<small>Rujukan: {current.sourceLocator || "materi belajar Kelas 4"}</small></div>
        {result.correct && <span className="floating-star">⭐ +10</span>}
      </div>}
      <div className="quiz-sources"><span><BookOpen size={16} /> Rujukan materi</span><div>{sourceLinks.map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={source.id}>{source.title} ↗</a>)}</div></div>
      <div className="quiz-controls">{!result ? <button className="button primary" disabled={!canSubmit || submitting} onClick={submitAnswer}>{submitting ? "Memeriksa…" : "Periksa dulu, baru lanjut"} <ArrowRight size={18} /></button> : <button className="button primary" onClick={nextQuestion}>{index + 1 === questions.length ? "Lihat hasil" : "Soal berikutnya"} <ArrowRight size={18} /></button>}</div>
    </section>}
    {!busy && !error && !current && questions.length > 0 && <section className="message-card finish-card"><SceneBanner className="compact" numbersDy={48}><CharacterArt character="nara" variant={{ type: "expression", name: "celebrating" }} size={124} alt="Nara merayakan usahamu" /><CharacterArt character="nusa" variant={{ type: "expression", name: "laughing" }} size={124} alt="Nusa ikut merayakan" /></SceneBanner><div className="finish-stars" aria-hidden="true"><span>★</span><span>★</span><span>★</span></div><p className="eyebrow">PETUALANGAN SELESAI</p><h2>Hebat, {user?.nama_tampilan?.trim() || user?.username}!{topic ? ` Topik ${topic.title} selesai!` : ""}</h2><p>Benar {correctCount} dari {totalCount} soal. Setiap latihan membuatmu makin paham.</p>
      <div className="finish-stats">
        <div className="stat-card"><span className="stat-icon teal"><BadgeCheck size={22} /></span><strong>Benar {correctCount} dari {totalCount}</strong><span>Jawaban benar</span></div>
        <div className="stat-card"><span className="stat-icon amber"><Star size={22} fill="currentColor" /></span><strong>+{correctCount * 10} XP</strong><span>Bintang baru</span></div>
        <div className="stat-card"><span className="stat-icon coral"><Flag size={22} /></span><strong>{marked.size} soal</strong><span>Ditandai susah</span></div>
      </div>
      {marked.size > 0 && <div className="finish-quote"><CharacterArt character="nara" variant={{ type: "avatar" }} size={52} alt="Avatar Nara" /><p><strong>Soal yang kamu tandai akan dibahas guru di kelas.</strong><br />Hebat, kamu berani bilang soal mana yang susah!</p></div>}
      <div className="finish-actions">{nextTopic ? <a className="button primary" href={`/naranusa/latihan/?topicId=${encodeURIComponent(nextTopic.id)}`}>Topik berikutnya <ArrowRight size={18} /></a> : topic ? <Link className="button primary" href={`/mapel/${topic.subjectId}`}>Topik berikutnya <ArrowRight size={18} /></Link> : null}<Link className="button secondary" href="/">Kembali ke Beranda <ArrowRight size={18} /></Link></div></section>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;
}

