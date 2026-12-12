"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, BadgeCheck, BookOpen, Check, Clock, Flag, Globe2, Heart, Star, X } from "lucide-react";
import AppShell, { useSessionUser } from "@/components/app-shell";
import NaraMascot from "@/components/nara-mascot";
import { CharacterArt } from "@/components/character-art";
import { SceneBanner } from "@/components/scene-banner";
import { subjects, topics, sourcesByIds } from "@/content/curriculum";
import { AnswerRecorded, gasAction, LatihanKumpulResult, PublicQuestion, PublicTopic } from "@/lib/api";
import { getTopicsCached } from "@/lib/catalog-cache";
import { readSessionToken } from "@/lib/session";
import { pilihButuhPerhatian } from "@/lib/perhatian";
import "@/components/student-alignment.css";
import "@/components/mockup.css";

type QuestionListResponse = { ok: true; questions: PublicQuestion[]; sudahBenar: string[] };
type QuizMode = "topic" | "misi" | "ujian" | "cepat";
type Cluster = "erlangga" | "bebas";
type JumlahSoal = 10 | 15 | 20;
type TampilanHasil = "ringkasan" | "bahas";

// Jawaban anak per soal. PG menyimpan indeks ASLI (bukan posisi tampil);
// isian menyimpan teks apa adanya. Tidak ada field `correct` di sini —
// benar/salah baru datang dari latihan.kumpul.
type JawabanEntry = { choice?: number; answer?: string };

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

const HURUF_OPSI = ["A", "B", "C", "D"];

function formatMmSs(totalDetik: number): string {
  const detik = Math.max(0, totalDetik);
  const menit = Math.floor(detik / 60);
  const sisa = detik % 60;
  return `${String(menit).padStart(2, "0")}:${String(sisa).padStart(2, "0")}`;
}

function formatDurasi(totalDetik: number | null | undefined): string {
  if (totalDetik === null || totalDetik === undefined) return "—";
  const detik = Math.max(0, Math.round(totalDetik));
  if (detik < 60) return `${detik} dtk`;
  const menit = Math.floor(detik / 60);
  const sisa = detik % 60;
  return `${menit} mnt ${sisa} dtk`;
}

// Tanda pemahaman per topik (§3.5 brief — aturan FIX, sama seperti K4).
function tandaPemahaman(
  akurasi: number,
  rataTopik: number | null,
  rataPaket: number | null,
): string | null {
  if (rataTopik === null || rataPaket === null) {
    if (akurasi < 60) return "Perlu latihan lagi";
    if (akurasi >= 80) return "Sudah lancar";
    return null;
  }
  const lambat = rataTopik > rataPaket;
  if (akurasi >= 80) return lambat ? "Lambat tapi benar" : "Sudah lancar";
  if (akurasi < 60) return lambat ? "Perlu latihan lagi" : "Cepat tapi banyak salah";
  return null;
}

export default function QuizScreen() {
  return <AppShell audience="student" title="Latihan soal"><QuizContent /></AppShell>;
}

function QuizContent() {
  const router = useRouter();
  const user = useSessionUser();
  const [topicId, setTopicId] = useState("");
  const [mode, setMode] = useState<QuizMode>("topic");
  const [questions, setQuestions] = useState<PublicQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<number | null>(null);
  const [answerText, setAnswerText] = useState("");
  // Soal yang bisa diedit ulang (dibuka kembali lewat "Ubah jawaban").
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [marked, setMarked] = useState<Set<string>>(() => new Set());
  const [markBusy, setMarkBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [choiceOrders, setChoiceOrders] = useState<Record<string, number[]>>({});
  const [sourceTopic, setSourceTopic] = useState<PublicTopic | null>(null);
  const [sourceReady, setSourceReady] = useState(false);
  const [sourceChoice, setSourceChoice] = useState<Cluster | null>(null);
  const [sourceStarted, setSourceStarted] = useState(false);
  const [jumlahSoal, setJumlahSoal] = useState<JumlahSoal>(10);
  // Jumlah isian target vs aktual sesi (untuk catatan jujur di UI mode topik).
  const [isianTarget, setIsianTarget] = useState(0);
  const [isianAktual, setIsianAktual] = useState(0);

  // State penilaian tertunda (feedback ditunda v13.6.0).
  const [jawaban, setJawaban] = useState<Record<string, JawabanEntry>>({});
  const [paketMulaiAt, setPaketMulaiAt] = useState<number | null>(null);
  const [dilihatPada, setDilihatPada] = useState<Record<string, number>>({});
  const [disimpanPada, setDisimpanPada] = useState<Record<string, number>>({});
  const [elapsedDetik, setElapsedDetik] = useState(0);
  const [hasilKumpul, setHasilKumpul] = useState<LatihanKumpulResult | null>(null);
  const [busyKumpul, setBusyKumpul] = useState(false);
  const [kumpulError, setKumpulError] = useState("");
  const [bahasId, setBahasId] = useState<string | null>(null);
  const [tampilanHasil, setTampilanHasil] = useState<TampilanHasil>("ringkasan");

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
        setQuestions(merged);
        // Arsip tanda soal susah milik murid: muat dari server supaya tanda
        // sesi sebelumnya tidak terlihat hilang (perbaikan beta tester).
        gasAction<{ ok: true; tandai: { questionId: string }[] }>("tandai.saya", { token })
          .then((arsip) => {
            if (!active) return;
            const ids = new Set(merged.map((item) => item.id));
            setMarked(new Set(arsip.tandai.map((t) => t.questionId).filter((id) => ids.has(id))));
          })
          .catch(() => { /* tanda lokal sesi ini tetap jalan walau arsip gagal dimuat */ });
        setIndex(0);
        setChoice(null);
        setAnswerText("");
        setEditing(false);
        // Reset seluruh state penilaian tertunda untuk sesi baru.
        setJawaban({});
        setDilihatPada({});
        setDisimpanPada({});
        setHasilKumpul(null);
        setBahasId(null);
        setTampilanHasil("ringkasan");
        setBusyKumpul(false);
        setKumpulError("");
        setElapsedDetik(0);
        setPaketMulaiAt(merged.length > 0 ? Date.now() : null);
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

  // Timer count-up: jalan sampai kumpul (hasilKumpul) atau paket belum mulai.
  useEffect(() => {
    if (paketMulaiAt === null || hasilKumpul) return;
    const tick = () => setElapsedDetik(Math.max(0, Math.round((Date.now() - paketMulaiAt) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [paketMulaiAt, hasilKumpul]);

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
  // Catatan jujur: sesi lebih pendek dari pilihan karena pool total < jumlahSoal
  // (backfill pun tidak cukup). Hanya berlaku di mode topik.
  const sesiLebihPendek = mode === "topic" && questions.length > 0 && questions.length < jumlahSoal;

  const existingJawaban = current ? jawaban[current.id] : undefined;
  // Soal dianggap "sudah disimpan" bila ia ada di state jawaban. Selama
  // editing, input dibuka kembali walau sudah tersimpan.
  const currentTersimpan = !!existingJawaban;
  const inputTerkunci = currentTersimpan && !editing;
  const canSubmit = currentIsIsian ? answerText.trim().length > 0 : choice !== null;
  const terjawabCount = Object.keys(jawaban).length;

  // Catat kapan soal pertama kali dilihat (jangan timpa bila sudah ada).
  useEffect(() => {
    if (!current) return;
    const qid = current.id;
    setDilihatPada((before) => (before[qid] !== undefined ? before : { ...before, [qid]: Date.now() }));
  }, [current]);

  // Saat soal aktif berubah, muat nilai yang sudah tersimpan (bila ada) ke
  // input supaya anak melihat pilihannya lagi. Belum tersimpan = input kosong.
  useEffect(() => {
    if (!current) {
      setChoice(null);
      setAnswerText("");
      setEditing(false);
      return;
    }
    const existing = jawaban[current.id];
    if (existing && !isIsian(current) && typeof existing.choice === "number") {
      const order = choiceOrders[current.id] ?? [0, 1, 2, 3];
      const posisi = order.indexOf(existing.choice);
      setChoice(posisi >= 0 ? posisi : null);
    } else {
      setChoice(null);
    }
    setAnswerText(existing && isIsian(current) && typeof existing.answer === "string" ? existing.answer : "");
    setEditing(false);
    setError("");
    // sengaja bergantung pada current.id & choiceOrders; state jawaban dibaca
    // sekali saat soal dibuka (perubahan jawaban sendiri ditangani submit).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, choiceOrders]);

  function keSoal(next: number) {
    if (next < 0 || next >= questions.length) return;
    setIndex(next);
    setError("");
  }

  async function simpanJawaban() {
    if (!current || submitting) return;
    const token = readSessionToken();
    if (!token) return;
    if (currentIsIsian) {
      // Server yang trim + validasi; client cukup menolak submit kosong.
      if (!answerText.trim()) return;
    } else if (choice === null) {
      return;
    }
    const qid = current.id;
    setSubmitting(true);
    setError("");
    try {
      if (currentIsIsian) {
        await gasAction<AnswerRecorded>("answers.submit", { token, questionId: qid, answer: answerText });
        setJawaban((before) => ({ ...before, [qid]: { answer: answerText } }));
      } else {
        // PG: kirim indeks ASLI jawaban (server menilai berdasarkan answerIndex
        // di Sheet), bukan posisi tampil setelah jawaban diacak.
        const order = choiceOrders[qid] ?? [0, 1, 2, 3];
        const originalIndex = order[choice as number];
        await gasAction<AnswerRecorded>("answers.submit", { token, questionId: qid, choice: originalIndex });
        setJawaban((before) => ({ ...before, [qid]: { choice: originalIndex } }));
      }
      setDisimpanPada((before) => ({ ...before, [qid]: Date.now() }));
      setEditing(false);
      // Lanjut ke soal berikutnya bila ada; kalau sudah terakhir, tetap di sini.
      if (index + 1 < questions.length) {
        setIndex(index + 1);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Jawaban belum tersimpan. Coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  function ubahJawaban() {
    if (!current) return;
    const existing = jawaban[current.id];
    if (existing && !isIsian(current) && typeof existing.choice === "number") {
      const order = choiceOrders[current.id] ?? [0, 1, 2, 3];
      const posisi = order.indexOf(existing.choice);
      setChoice(posisi >= 0 ? posisi : null);
    } else {
      setChoice(null);
    }
    setAnswerText(existing && isIsian(current) && typeof existing.answer === "string" ? existing.answer : "");
    setEditing(true);
    setError("");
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

  const kumpulkanJawaban = useCallback(async () => {
    if (!questions.length || busyKumpul) return;
    const token = readSessionToken();
    if (!token) return;
    const belum = questions.filter((item) => !jawaban[item.id]).length;
    const pesan = belum > 0
      ? `Masih ada ${belum} soal yang belum dijawab. Kumpulkan sekarang? Soal yang kosong dihitung salah.`
      : "Kumpulkan jawabanmu sekarang?";
    if (typeof window !== "undefined" && !window.confirm(pesan)) return;
    setBusyKumpul(true);
    setKumpulError("");
    const questionIds = questions.map((item) => item.id);
    const jawabanPayload: Record<string, number | string> = {};
    const waktuPayload: Record<string, number> = {};
    questions.forEach((item) => {
      const entry = jawaban[item.id];
      if (!entry) return;
      if (isIsian(item)) {
        if (typeof entry.answer === "string") jawabanPayload[item.id] = entry.answer;
      } else if (typeof entry.choice === "number") {
        jawabanPayload[item.id] = entry.choice;
      }
      const lihat = dilihatPada[item.id];
      const simpan = disimpanPada[item.id];
      if (lihat !== undefined && simpan !== undefined) {
        waktuPayload[item.id] = Math.max(0, Math.round((simpan - lihat) / 1000));
      }
    });
    const durasiDetik = paketMulaiAt !== null ? Math.max(0, Math.round((Date.now() - paketMulaiAt) / 1000)) : undefined;
    try {
      const result = await gasAction<LatihanKumpulResult>("latihan.kumpul", {
        token,
        questionIds,
        jawaban: jawabanPayload,
        ...(Object.keys(waktuPayload).length > 0 ? { waktu: waktuPayload } : {}),
        ...(durasiDetik !== undefined ? { durasiDetik } : {}),
      });
      setHasilKumpul(result);
      setIndex(questions.length);
      setTampilanHasil("ringkasan");
      setBahasId(null);
    } catch (reason) {
      setKumpulError(reason instanceof Error ? reason.message : "Belum bisa mengumpulkan jawaban. Coba lagi.");
    } finally {
      setBusyKumpul(false);
    }
  }, [questions, jawaban, dilihatPada, disimpanPada, paketMulaiAt, busyKumpul]);

  function tutupSesi() {
    if (typeof window !== "undefined" && !window.confirm("Keluar? Jawaban yang belum dikumpulkan akan hilang.")) return;
    // Pakai router (basePath-aware) — window.location.assign("/mapel/...")
    // mengabaikan basePath /naranusa dan mendarat di 404 (11 Des 2026).
    router.push(topic ? `/mapel/${topic.subjectId}` : "/");
  }

  const hasilItemMap = useMemo(() => {
    const map = new Map<string, LatihanKumpulResult["hasil"][number]>();
    hasilKumpul?.hasil.forEach((item) => map.set(item.id, item));
    return map;
  }, [hasilKumpul]);

  const butuhPerhatian = useMemo(() => {
    if (!hasilKumpul) return [];
    return pilihButuhPerhatian(hasilKumpul.hasil);
  }, [hasilKumpul]);

  const streakXp = hasilKumpul ? hasilKumpul.benar * 10 : 0;

  return <div className="student-alignment student-quiz">
    <div className="content-toolbar">{hasilKumpul ? <Link href={topic ? `/mapel/${topic.subjectId}` : "/"} className="back-link"><X size={18} /> Tutup</Link> : <button type="button" className="back-link" onClick={tutupSesi}><X size={18} /> Tutup</button>}<span className="pill-label">{label}</span></div>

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

    {!busy && !hasilKumpul && current && subject && topic && <section className="quiz-card">
      {sesiLebihPendek && <p className="notice" role="status">{`Kamu memilih ${jumlahSoal} soal, tapi topik ini baru punya ${questions.length} soal, jadi sesi ini ada ${questions.length} soal.`}</p>}
      {mode === "topic" && isianTarget > 0 && isianAktual < isianTarget && <p className="notice" role="status">{isianAktual === 0
        ? `Sesi ini tanpa soal isian karena topik ini belum punya soal isian.`
        : `Topik ini baru punya ${isianAktual} soal isian, jadi sesi ini ada ${isianAktual} soal isian.`}</p>}
      <div className="quiz-topline"><div className="quiz-subject"><span className="subject-icon" style={{ color: subject.color, background: subject.tint }}>{subject.icon}</span><div><strong>{subject.name} • {topic.title}</strong></div></div><div className="quiz-topline-right"><span className="question-timer"><Clock size={15} /><span className="timer-value">{formatMmSs(elapsedDetik)}</span></span><span className="question-counter">{index + 1} / {questions.length}</span><span className="question-counter">Terjawab {terjawabCount} / {questions.length}</span></div></div>
      <div className="quiz-progress"><span style={{ width: `${(terjawabCount / questions.length) * 100}%`, background: subject.color }} /></div>
      <div className="quiz-difficult-row"><button className={`flag-button ${isMarked ? "marked" : ""}`} onClick={toggleDifficult} disabled={markBusy} aria-pressed={isMarked}><Flag size={18} fill={isMarked ? "currentColor" : "none"} />{isMarked ? "Soal ditandai sulit" : "Soal ini susah"}</button><span>Tanda tersimpan di akunmu — wali dan guru bisa melihat arsipnya</span></div>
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
              disabled={inputTerkunci || submitting}
              onChange={(event) => setAnswerText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void simpanJawaban();
                }
              }}
              autoComplete="off"
            />
          </div>
        : <div className="answer-options" role="radiogroup" aria-label="Pilih satu jawaban">
            {displayOrder.map((originalIndex, optionIndex) => {
              const text = (current.choices ?? [])[originalIndex];
              const selected = choice === optionIndex;
              return <button className={`answer-choice no-bullet ${selected ? "selected" : ""}`} key={`${current.id}-${originalIndex}`} role="radio" aria-checked={selected} disabled={inputTerkunci || submitting} onClick={() => setChoice(optionIndex)}>
                <span>{text}</span>{selected && <Check size={21} className="choice-check" />}
              </button>;
            })}
          </div>}
      {error && <p className="notice" role="status">{error}</p>}
      <div className="quiz-sources"><span><BookOpen size={16} /> Rujukan materi</span><div>{sourceLinks.map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={source.id}>{source.title} ↗</a>)}</div></div>
      <div className="quiz-controls">
        <button className="button secondary" onClick={() => keSoal(index - 1)} disabled={index === 0}>Sebelumnya <ArrowLeft size={18} /></button>
        {currentTersimpan && !editing
          ? <button className="button secondary" onClick={ubahJawaban}>Ubah jawaban</button>
          : <button className="button primary" disabled={!canSubmit || submitting} onClick={simpanJawaban}>{submitting ? "Menyimpan…" : "Simpan & lanjut"} <ArrowRight size={18} /></button>}
        <button className="button secondary" onClick={() => keSoal(index + 1)} disabled={index + 1 >= questions.length}>Berikutnya <ArrowRight size={18} /></button>
      </div>
      <div className="quiz-grid" role="navigation" aria-label="Nomor soal">
        {questions.map((item, i) => {
          const sudah = !!jawaban[item.id];
          const ditandai = marked.has(item.id);
          return <button key={item.id} type="button" className={`quiz-grid-cell${i === index ? " active" : ""}${sudah ? " answered" : ""}${ditandai ? " marked" : ""}`} aria-current={i === index ? "true" : undefined} aria-label={`Soal ${i + 1}${sudah ? ", sudah dijawab" : ", belum dijawab"}${ditandai ? ", ditandai susah" : ""}`} onClick={() => keSoal(i)}>{i + 1}{ditandai && <Flag size={11} className="grid-flag" aria-hidden="true" />}{sudah && <span className="grid-dot" aria-hidden="true" />}</button>;
        })}
      </div>
      {kumpulError && <p className="notice" role="alert">{kumpulError}</p>}
      <div className="quiz-controls">
        <button className="button primary" onClick={() => { void kumpulkanJawaban(); }} disabled={busyKumpul}>{busyKumpul ? "Mengumpulkan…" : "Kumpulkan jawaban"} <ArrowRight size={18} /></button>
      </div>
    </section>}

    {hasilKumpul && tampilanHasil === "ringkasan" && <section className="message-card finish-card"><SceneBanner className="compact" numbersDy={48}><CharacterArt character="nara" variant={{ type: "expression", name: "celebrating" }} size={124} alt="Nara merayakan usahamu" /><CharacterArt character="nusa" variant={{ type: "expression", name: "laughing" }} size={124} alt="Nusa ikut merayakan" /></SceneBanner><div className="finish-stars" aria-hidden="true"><span>★</span><span>★</span><span>★</span></div><p className="eyebrow">PETUALANGAN SELESAI</p>
      <h2>Hebat, {user?.nama_tampilan?.trim() || user?.username}!{topic ? ` Topik ${topic.title} selesai!` : ""}</h2>
      <p>Skor kamu {hasilKumpul.skor} — benar {hasilKumpul.benar} dari {hasilKumpul.total} soal. Setiap latihan membuatmu makin paham.</p>
      <div className="finish-stats">
        <div className="stat-card"><span className="stat-icon teal"><BadgeCheck size={22} /></span><strong>Benar {hasilKumpul.benar} dari {hasilKumpul.total}</strong><span>Skor {hasilKumpul.skor}</span></div>
        <div className="stat-card"><span className="stat-icon amber"><Star size={22} fill="currentColor" /></span><strong>+{streakXp} XP</strong><span>Bintang baru</span></div>
        <div className="stat-card"><span className="stat-icon coral"><Flag size={22} /></span><strong>{marked.size} soal</strong><span>Ditandai susah</span></div>
        <div className="stat-card"><span className="stat-icon teal"><Clock size={22} /></span><strong>{formatDurasi(hasilKumpul.durasiDetik)}</strong><span>Total waktu</span></div>
      </div>
      <p className="finish-note">Rata-rata {hasilKumpul.rataDetikPerSoal !== null ? `${hasilKumpul.rataDetikPerSoal} dtk` : "—"} per soal.</p>
      <div className="finish-breakdown">
        <h3>Perbandingan jenis soal</h3>
        <ul>
          <li>Pilihan ganda: <strong>{hasilKumpul.perJenis.pg.benar}</strong> / {hasilKumpul.perJenis.pg.total}</li>
          <li>Isian: <strong>{hasilKumpul.perJenis.isian.benar}</strong> / {hasilKumpul.perJenis.isian.total}</li>
        </ul>
      </div>
      {hasilKumpul.perTopik.length > 0 && <div className="finish-breakdown">
        <h3>Per topik</h3>
        <ul>
          {hasilKumpul.perTopik.map((item) => {
            const akurasi = item.total > 0 ? (item.benar / item.total) * 100 : 0;
            const tanda = tandaPemahaman(akurasi, item.rataDetikPerSoal, hasilKumpul.rataDetikPerSoal);
            return <li key={item.topicId}><strong>{item.title}</strong> — {item.benar}/{item.total}{tanda ? ` · ${tanda}` : ""}{item.rataDetikPerSoal !== null ? ` · ${item.rataDetikPerSoal} dtk/soal` : ""}</li>;
          })}
        </ul>
      </div>}
      {butuhPerhatian.length > 0 && <div className="finish-breakdown">
        <h3>Soal yang butuh perhatian</h3>
        <ul>
          {butuhPerhatian.map((item) => {
            const q = questions.find((entry) => entry.id === item.id);
            const nomor = questions.findIndex((entry) => entry.id === item.id) + 1;
            return <li key={item.id}><button type="button" className="perhatian-item" onClick={() => { setTampilanHasil("bahas"); setBahasId(item.id); }}><strong>Soal {nomor}</strong> — {q ? q.stem.slice(0, 80) : item.id}{q && q.stem.length > 80 ? "…" : ""}</button></li>;
          })}
        </ul>
      </div>}
      {marked.size > 0 && <div className="finish-breakdown">
        <h3>Soal yang kamu tandai susah</h3>
        <ul>
          {questions.filter((item) => marked.has(item.id)).map((item) => {
            const nomor = questions.findIndex((entry) => entry.id === item.id) + 1;
            return <li key={item.id}><button type="button" className="perhatian-item" onClick={() => { setTampilanHasil("bahas"); setBahasId(item.id); }}><Flag size={13} aria-hidden="true" /> <strong>Soal {nomor}</strong> — {item.stem.slice(0, 80)}{item.stem.length > 80 ? "…" : ""}</button></li>;
          })}
        </ul>
        <p className="finish-note">Tanda ini tersimpan di akunmu. Wali dan guru bisa melihat arsipnya untuk dibahas bersama.</p>
      </div>}
      {marked.size > 0 && <div className="finish-quote"><CharacterArt character="nara" variant={{ type: "avatar" }} size={52} alt="Avatar Nara" /><p><strong>Soal yang kamu tandai akan dibahas guru di kelas.</strong><br />Hebat, kamu berani bilang soal mana yang susah!</p></div>}
      <div className="finish-actions">
        <button className="button primary" onClick={() => { setTampilanHasil("bahas"); setBahasId(null); }}>Bahas soal <ArrowRight size={18} /></button>
        {nextTopic ? <a className="button primary" href={`/naranusa/latihan/?topicId=${encodeURIComponent(nextTopic.id)}`}>Topik berikutnya <ArrowRight size={18} /></a> : topic ? <Link className="button primary" href={`/mapel/${topic.subjectId}`}>Topik berikutnya <ArrowRight size={18} /></Link> : null}
        <Link className="button secondary" href="/">Kembali ke Beranda <ArrowRight size={18} /></Link>
      </div>
    </section>}

    {hasilKumpul && tampilanHasil === "bahas" && <section className="message-card finish-card">
      <div className="content-toolbar"><button type="button" className="back-link" onClick={() => { setTampilanHasil("ringkasan"); setBahasId(null); }}><ArrowLeft size={18} /> Ringkasan</button></div>
      <h2>Bahas soal</h2>
      <p>Klik nomor soal untuk melihat jawabanmu, kunci, dan pembahasan.</p>
      <div className="quiz-grid" role="navigation" aria-label="Nomor soal pembahasan">
        {questions.map((item, i) => {
          const hasil = hasilItemMap.get(item.id);
          const status = !hasil || hasil.jawabanmu === null ? "belum" : hasil.benar ? "benar" : "salah";
          return <button key={item.id} type="button" className={`quiz-grid-cell${bahasId === item.id ? " active" : ""} ${status}`} aria-label={`Soal ${i + 1}, ${status}`} onClick={() => setBahasId(item.id)}>{i + 1}{status === "benar" && <Check size={14} />}{status === "salah" && <X size={14} />}</button>;
        })}
      </div>
      {(() => {
        const target = bahasId ? questions.find((entry) => entry.id === bahasId) : null;
        const hasil = bahasId ? hasilItemMap.get(bahasId) : null;
        if (!target || !hasil) return <p className="finish-note">Pilih nomor soal di atas untuk mulai bahas.</p>;
        const nomor = questions.findIndex((entry) => entry.id === target.id) + 1;
        const isPg = !isIsian(target);
        const order = choiceOrders[target.id] ?? [0, 1, 2, 3];
        // kunci/jawabanmu dari server adalah HURUF indeks ASLI (A=0..D=3).
        // Bandingkan lewat indeks asli, BUKAN huruf posisi tampil (acak).
        const kunciIdx = hasil.kunci ? HURUF_OPSI.indexOf(hasil.kunci) : -1;
        const jawabanIdx = hasil.jawabanmu ? HURUF_OPSI.indexOf(hasil.jawabanmu) : -1;
        return <div className="bahas-detail">
          <h3>Soal {nomor}</h3>
          <p className="question-text">{target.stem}</p>
          {isPg
            ? <div className="answer-options" role="list">
                {order.map((originalIndex) => {
                  const text = (target.choices ?? [])[originalIndex];
                  const isKunci = originalIndex === kunciIdx;
                  const isPilihanku = originalIndex === jawabanIdx;
                  return <div key={`${target.id}-${originalIndex}`} className={`answer-choice no-bullet${isKunci ? " is-correct" : ""}${isPilihanku && !isKunci ? " is-wrong" : ""}`}>
                    <span>{text}</span>
                    {isKunci && <span className="choice-tag">Kunci</span>}
                    {isPilihanku && <span className="choice-tag">Jawabanmu</span>}
                  </div>;
                })}
              </div>
            : <div className="bahas-isian">
                <p><strong>Jawabanmu:</strong> {hasil.jawabanmu ?? <em>belum dijawab</em>}</p>
                <p><strong>Kunci:</strong> {hasil.kunci}</p>
              </div>}
          <p className="bahas-pembahasan"><strong>Pembahasan:</strong> {hasil.pembahasan || "Belum ada pembahasan."}</p>
          {hasil.detik !== null && <p className="finish-note">Waktu di soal ini: {formatDurasi(hasil.detik)}</p>}
          <p className="finish-note">Rujukan: {target.sourceLocator || "materi belajar Kelas 4"}</p>
          <div className="quiz-sources"><span><BookOpen size={16} /> Rujukan materi</span><div>{sourcesByIds(target.sourceIds).map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={source.id}>{source.title} ↗</a>)}</div></div>
        </div>;
      })()}
      <div className="finish-actions"><button className="button secondary" onClick={() => { setTampilanHasil("ringkasan"); setBahasId(null); }}>Kembali ke ringkasan <ArrowRight size={18} /></button><Link className="button primary" href="/">Kembali ke Beranda <ArrowRight size={18} /></Link></div>
    </section>}

    {!busy && !error && !current && questions.length > 0 && !hasilKumpul && <div className="message-card"><div className="mascot-disc"><Heart size={28} /></div><p>Kumpulkan jawabanmu untuk melihat hasil, ya.</p><button className="button primary" onClick={() => { void kumpulkanJawaban(); }} disabled={busyKumpul}>{busyKumpul ? "Mengumpulkan…" : "Kumpulkan jawaban"} <ArrowRight size={18} /></button>{kumpulError && <p className="notice" role="alert">{kumpulError}</p>}</div>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;
}
