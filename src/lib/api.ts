import { clearSessionToken } from "@/lib/session";

// Endpoint produksi: API Vercel (Supabase) sejak cutover 11 Des 2026.
// ROLLBACK: kalau API Vercel bermasalah, ganti VERCEL_ENDPOINT di gasAction
// di bawah kembali ke GAS_ENDPOINT (satu baris) — GAS + Sheet disimpan
// minimal 2 minggu sebagai cadangan read-only.
export const VERCEL_ENDPOINT =
  "https://nara-nusa.vercel.app/naranusa/api/exec/";

export const GAS_ENDPOINT =
  "https://script.google.com/macros/s/AKfycby7vl0iYoN02nvmdmnr_B8ubWxXOF-mZpf4MSuGC22LtjKknr9j9XnoYFe4m-fqdA-n/exec";

export const GAS_ENDPOINT_STAGING =
  "https://script.google.com/macros/s/AKfycbwlOwqllQymZdp6LWkTUUI9OyiU5guxx2_RqspY7zmetSv-z40h8E3kg8lg_KLo7zk/exec";

const GAS_STAGING_KEY = "naranusa-gas";

export function isGasStaging(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(GAS_STAGING_KEY) === "staging";
  } catch {
    return false;
  }
}

export function setGasStaging(v: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (v) window.localStorage.setItem(GAS_STAGING_KEY, "staging");
    else window.localStorage.removeItem(GAS_STAGING_KEY);
  } catch {
    /* mode privat bisa melempar */
  }
}

export function readGasStagingFromUrl(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    const gas = url.searchParams.get("gas");
    if (gas !== "staging" && gas !== "produksi") return;
    setGasStaging(gas === "staging");
    url.searchParams.delete("gas");
    const next = url.pathname + (url.searchParams.toString() ? `?${url.searchParams.toString()}` : "") + url.hash;
    window.history.replaceState({}, "", next);
  } catch {
    /* abaikan bila URL tidak bisa diparse */
  }
}

export type ApiEnvelope = { ok: boolean; error?: { code: string; message: string } };
export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

export type PublicSubject = {
  id: string; name: string; shortName: string; icon: string; color: string; tint: string;
  description: string; soalTersedia: number; soalErlangga?: number; soalBebas?: number;
};
export type PublicTopic = {
  id: string; subjectId: string; title: string; chapter: string; objective: string; soalTersedia: number;
  soalErlangga?: number; soalBebas?: number;
};
export type PublicQuestion = {
  id: string; subjectId: string; topicId: string; type: string; stem: string;
  // Soal pilihan ganda mengirim `choices`; soal isian TIDAK mengirimnya
  // (server menilai di sisi server, kunci tidak pernah sampai ke client).
  choices?: string[]; sourceIds: string[]; sourceLocator: string; cp_ref: string;
  atp_goal_id: string; difficulty: string; version: number;
};
export type ProgressRow = {
  username: string; topicId: string; percobaan: number; benar: number; terakhir_pada: string;
};
// Feedback ditunda (v13.6.0): answers.submit hanya mengonfirmasi pencatatan.
// Tidak ada lagi correct/explanation/expectedAnswer/progress di respons.
export type AnswerRecorded = { ok: true; recorded: true };

export type TkaStimulus = { id: string; jenis: string; isi: string };
export type TkaQuestion = {
  id: string; stimulus_id: string; tipe_soal: "pg" | "mcma" | "kategori" | "isian";
  pertanyaan: string; opsi: string[]; indikator_tka: string; level: string;
};
export type TkaPackage = {
  ok: true; attemptId: string; mapel: string; jenis: "tka" | "followup";
  durasiMenit: number; totalSoal: number;
  stimuli: TkaStimulus[]; questions: TkaQuestion[];
};
export type TkaHasilItem = { id: string; benar: boolean; kunci: string; pembahasan: string; detik?: number | null };
export type TkaSubmitResult = {
  ok: true; skor: number; benar: number; total: number; terlambat: boolean;
  skorPerIndikator: Record<string, { benar: number; total: number }>;
  hasil: TkaHasilItem[];
};

// Latihan v2 (D-046). Endpoint latihan.getTopik / latihan.getPaket hanya
// bicara kontrak v2; soal per soal membawa bab + subbab.
export type LatihanSubbab = { subbab: string; jumlah: number };
export type LatihanBab = {
  bab: string; sumber_id: string; subbab: LatihanSubbab[]; jumlah: number;
};
export type LatihanBuku = { sumber_id: string; judul: string };
export type LatihanMode = {
  id: string; label: string; bab: string[]; jumlah: number;
};
export type LatihanTopik = {
  ok: true; mapel: string;
  buku: LatihanBuku[];
  bab: LatihanBab[];
  mode: LatihanMode[];
};
export type LatihanQuestion = TkaQuestion & { bab: string; subbab: string };
export type LatihanPaket = {
  ok: true; attemptId: string; mapel: string; jenis: "latihan"; durasiMenit: number;
  totalSoal: number; stimuli: TkaStimulus[]; questions: LatihanQuestion[];
  mode: string; bab: string[]; jumlahDiminta: number; jumlahDiberi: number; kurang: boolean;
  isianCapBestEffort?: boolean;
};
export type LatihanPerBab = { bab: string; benar: number; total: number; rataDetikPerSoal?: number | null };
// Latihan v2 Kelas 4 (getTopikK4 / getPaketK4 / answers.submit).
export type LatihanK4TopikItem = { topicId: string; title: string; jumlahPg: number; jumlahIsian: number };
export type LatihanK4Bab = { bab: string; chapter: string; topik: LatihanK4TopikItem[]; jumlahPg: number; jumlahIsian: number };
export type LatihanK4Mode = { id: string; label: string; topicIds: string[]; jumlahPg: number; jumlahIsian: number };
export type LatihanK4Topik = { ok: true; subjectId: string; bab: LatihanK4Bab[]; mode: LatihanK4Mode[] };
export type LatihanK4Question = { id: string; subjectId: string; topicId: string; stem: string; sourceIds: string[]; sourceLocator: string; cp_ref: string; atp_goal_id: string; difficulty: string; version: number; type: "multiple-choice" | "isian"; choices?: string[] };
export type LatihanK4Paket = { ok: true; subjectId: string; topicIds: string[]; mode: string; jumlahDiminta: number; jumlahDiberi: number; jumlahIsianDiminta: number; jumlahIsianDiberi: number; kurang: boolean; questions: LatihanK4Question[] };

// Hasil kumpul (feedback ditunda). Dipakai K4 (latihan.kumpulK4) dan
// QuizScreen (latihan.kumpul). Satu-satunya sumber benar/salah setelah kumpul.
export type LatihanKumpulHasilItem = {
  id: string;
  topicId: string;
  benar: boolean;
  kunci: string;
  pembahasan: string;
  jawabanmu: string | null;
  detik: number | null;
};
export type LatihanKumpulPerTopik = {
  topicId: string;
  title: string;
  benar: number;
  total: number;
  rataDetikPerSoal: number | null;
};
export type LatihanKumpulPerJenis = {
  pg: { benar: number; total: number };
  isian: { benar: number; total: number };
};
export type LatihanKumpulK4Result = {
  ok: true;
  skor: number;
  benar: number;
  total: number;
  durasiDetik: number | null;
  rataDetikPerSoal: number | null;
  perTopik: LatihanKumpulPerTopik[];
  perJenis: LatihanKumpulPerJenis;
  hasil: LatihanKumpulHasilItem[];
  mode: string;
  topicIds: string[];
};
export type LatihanKumpulResult = {
  ok: true;
  skor: number;
  benar: number;
  total: number;
  durasiDetik: number | null;
  rataDetikPerSoal: number | null;
  perTopik: LatihanKumpulPerTopik[];
  perJenis: LatihanKumpulPerJenis;
  hasil: LatihanKumpulHasilItem[];
};

export type LatihanCekHasil = TkaSubmitResult & {
  perBab: LatihanPerBab[];
  durasiDetik?: number | null;
  rataDetikPerSoal?: number | null;
};

export async function gasAction<T extends ApiEnvelope>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(isGasStaging() ? GAS_ENDPOINT_STAGING : VERCEL_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ action, ...payload }),
      cache: "no-store",
      redirect: "follow",
    });
  } catch {
    throw new ApiError("NETWORK", "Koneksi belum tersambung. Periksa internet, lalu coba lagi.");
  }

  let data: ApiEnvelope;
  try {
    data = (await response.json()) as ApiEnvelope;
  } catch {
    throw new ApiError("NETWORK", "Server belum memberi jawaban yang bisa dibaca. Coba lagi.");
  }
  if (!response.ok) throw new ApiError("HTTP_" + response.status, "Permintaan belum berhasil. Coba lagi.");
  if (!data.ok) {
    if (action !== "auth.login" && data.error?.code === "UNAUTHORIZED" && typeof window !== "undefined") {
      clearSessionToken();
      window.location.assign("/naranusa/masuk/");
    }
    throw new ApiError(data.error?.code || "UNKNOWN", data.error?.message || "Permintaan belum berhasil. Coba lagi.");
  }
  return data as T;
}
