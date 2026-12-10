import type { PoolClient } from 'pg';
import { query, withTransaction } from '../db.ts';
import { requireAuth } from '../auth.ts';
import { auditTx, isBusyError } from './auth.ts';
import { SUBJECT_IDS, TOPICS } from '../data/topics.ts';
import { ok, err, type ApiEnvelope } from '../errors.ts';

export type AdminSoalAction =
  | 'admin.questions.list'
  | 'admin.questions.create'
  | 'admin.questions.update'
  | 'admin.import'
  | 'admin.review'
  | 'admin.pullBank';

type AdminSoalOpts = {
  fetch?: typeof fetch;
  deadlineMs?: number;
};

const REVIEW_STATUS = ['needs_teacher_review', 'approved', 'rejected'] as const;
const TOPIC_REVIEW_STATUS = ['Belum ditinjau', 'Ditinjau', 'Diedit'] as const;
const MAX_IMPORT = 100;
const BANK_SUPPORTED_MAPEL = ['mtk', 'tik', 'bi', 'ipas', 'pp', 'pai', 'pjok', 'seni', 'inggris'];
const BANK_REPO_BASE = 'https://raw.githubusercontent.com/dfhstores-design/bank-soal-sd/main/json/kelas-4/';
const BANK_PULL_DEADLINE_MS = 300 * 1000;
const BANK_MAX_ERRORS = 20;
export const BANK_MAPEL_UNSUPPORTED_MSG = 'mapel belum didukung — hanya mtk, tik, bi, ipas, pp, pai, pjok, seni, inggris';

type BankTopicConfig = {
  subjectId: string;
  sourceIds: string[];
  cpRef: string;
  topics: Record<string, string>;
};

const BANK_TOPIC_MAP: Record<string, BankTopicConfig> = {
  mtk: {
    subjectId: 'matematika',
    sourceIds: ['erlangga-mtk-2023'],
    cpRef: 'TOPIC_ID',
    topics: {
      1: 'mtk-bilangan',
      2: 'mtk-pecahan',
      3: 'mtk-pola',
      4: 'mtk-pengukuran',
      5: 'mtk-bangun-datar',
      6: 'mtk-data'
    }
  },
  tik: {
    subjectId: 'teknologi-informasi-komunikasi',
    sourceIds: ['erlangga-informatika-2023'],
    cpRef: 'Informatika',
    topics: {
      1: 'tik-berpikir-komputasional',
      2: 'tik-teknologi-informasi',
      3: 'tik-sistem-komputer',
      4: 'tik-jaringan-internet',
      5: 'tik-analisis-data',
      6: 'tik-algoritma',
      7: 'tik-dampak-sosial',
      8: 'tik-praktik-lintas-bidang'
    }
  },
  bi: {
    subjectId: 'bahasa-indonesia',
    sourceIds: ['erlangga-bi-2023'],
    cpRef: 'TOPIC_ID',
    topics: {
      1: 'indo-arah-perjalanan',
      2: 'indo-cerita-pekerjaan',
      3: 'indo-puisi',
      4: 'indo-laporan-sejarah'
    }
  },
  ipas: {
    subjectId: 'ipas',
    sourceIds: ['erlangga-ipas-2023'],
    cpRef: 'TOPIC_ID',
    topics: {
      1: 'ipas-energi',
      2: 'ipas-gaya',
      3: 'ipas-peta',
      4: 'ipas-iklim',
      5: 'ipas-daerah',
      6: 'ipas-peran',
      7: 'ipas-budaya',
      8: 'ipas-pahlawan-lingkungan'
    }
  },
  pp: {
    subjectId: 'pendidikan-pancasila',
    sourceIds: ['erlangga-pp-2023'],
    cpRef: 'TOPIC_ID',
    topics: {
      1: 'pancasila-anak-hebat',
      2: 'pancasila-hak-kewajiban',
      3: 'pancasila-keragaman',
      4: 'pancasila-bermasyarakat'
    }
  },
  pai: {
    subjectId: 'pendidikan-agama-islam',
    sourceIds: ['erlangga-pai-2023'],
    cpRef: 'TOPIC_ID',
    topics: {
      1: 'pai-hubungan-baik',
      2: 'pai-asmaulhusna',
      3: 'pai-keragaman',
      4: 'pai-norma',
      5: 'pai-balig',
      6: 'pai-hijrah',
      7: 'pai-silaturahim',
      8: 'pai-nabi-rasul',
      9: 'pai-sikap-terpuji',
      10: 'pai-salat',
      11: 'pai-madinah'
    }
  },
  pjok: {
    subjectId: 'pjok',
    sourceIds: ['erlangga-pjok-2023'],
    cpRef: 'TOPIC_ID',
    topics: {
      1: 'pjok-bergerak',
      2: 'pjok-bermain',
      3: 'pjok-memadukan-gerak',
      4: 'pjok-aktif-bugar',
      5: 'pjok-gaya-hidup-sehat'
    }
  },
  seni: {
    subjectId: 'seni',
    sourceIds: ['erlangga-seni-2023'],
    cpRef: 'TOPIC_ID',
    topics: {
      1: 'seni-rupa-lingkungan',
      2: 'seni-musik-bunyi',
      3: 'seni-tari-lingkungan',
      4: 'seni-teater-mengenal',
      5: 'seni-rupa-kreasi',
      6: 'seni-musik-irama',
      7: 'seni-tari-cerita',
      8: 'seni-teater-berkreasi'
    }
  },
  inggris: {
    subjectId: 'bahasa-inggris',
    sourceIds: ['erlangga-inggris-2023'],
    cpRef: 'TOPIC_ID',
    topics: {
      1: 'inggris-unit-1-2',
      3: 'inggris-unit-3-4',
      5: 'inggris-unit-5-review-1',
      6: 'inggris-unit-6',
      7: 'inggris-unit-7-8',
      9: 'inggris-unit-9-review-2',
      10: 'inggris-unit-10-11',
      12: 'inggris-unit-12-review-3'
    }
  }
};

type SoalDraft = {
  id: string;
  subjectId: string;
  topicId: string;
  type: 'multiple-choice' | 'isian';
  stem: string;
  choices: string[];
  answerIndex?: number;
  answerText?: string;
  alternatives?: string[];
  explanation: string;
  sourceIds: string[];
  sourceLocator: string;
  cp_ref: string;
  atp_goal_id: string;
  difficulty: string;
  ai_metadata?: string;
  reviewStatus: string;
  learnerAvailability: string;
  cluster: string;
  created_by_role?: string;
};

type BankSoalRow = {
  id: string;
  subject_id: string;
  topic_id: string;
  type: string;
  stem: string;
  choices: unknown;
  answer_index: number | null;
  explanation: string | null;
  source_ids: unknown;
  source_locator: string | null;
  cp_ref: string | null;
  atp_goal_id: string | null;
  difficulty: string | null;
  created_by_role: string | null;
  ai_metadata: unknown;
  review_status: string | null;
  learner_availability: string | null;
  version: number | null;
  cluster: string | null;
  answer_text: string | null;
  alternatives: unknown;
};

type BankMapResult =
  | { question: SoalDraft; id: string }
  | { question: null; id: string | null; reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

function parseSourceIds(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item));
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((item) => String(item));
    } catch {
      return [];
    }
  }
  return [];
}

function parseChoices(value: unknown): string[] | null {
  const arr = parseSourceIds(value);
  return arr.length === 4 ? arr : null;
}

function parseAlternatives(value: unknown): string[] {
  let arr: unknown;
  if (Array.isArray(value)) {
    arr = value;
  } else if (typeof value === 'string') {
    try {
      arr = JSON.parse(value);
    } catch {
      return [];
    }
  } else {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item === 'string') out.push(item);
  }
  return out;
}

function unwrapAiMetadata(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return '';
}

function roleToCreator(peran: string): string {
  if (peran === 'orang_tua') return 'parent';
  if (peran === 'guru') return 'teacher';
  if (peran === 'pemilik_admin') return 'admin';
  return 'admin';
}

export function normalizeStemKey(value: unknown): string {
  return String(value === null || value === undefined ? '' : value)
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function validateQuestion(
  q: unknown,
  forUpdate: boolean,
  knownSources: Set<string>,
  existingIds?: Set<string>
): string | null {
  if (!isRecord(q)) return 'Soal harus berupa objek.';

  if (!forUpdate) {
    if (typeof q.id !== 'string' || !q.id.trim()) return 'id wajib diisi.';
    if (existingIds && typeof q.id === 'string' && existingIds.has(q.id)) return 'id sudah dipakai.';
  }

  if (typeof q.subjectId !== 'string' || SUBJECT_IDS.indexOf(q.subjectId) < 0) return 'subjectId tidak valid.';
  if (typeof q.topicId !== 'string' || !TOPICS.some((t) => t.id === q.topicId)) return 'topicId tidak dikenal.';
  const topic = TOPICS.find((t) => t.id === q.topicId);
  if (topic && topic.subjectId !== q.subjectId) return 'topicId bukan bagian dari subjectId.';

  const qType = q.type === undefined || q.type === null ? 'multiple-choice' : q.type;
  if (qType !== 'multiple-choice' && qType !== 'isian') return 'type harus "multiple-choice" atau "isian".';

  if (typeof q.stem !== 'string' || q.stem.trim().length < 5) return 'stem terlalu pendek.';

  if (qType === 'multiple-choice') {
    if (!Array.isArray(q.choices) || q.choices.length !== 4) return 'choices harus 4 opsi.';
    for (let c = 0; c < 4; c++) {
      if (typeof q.choices[c] !== 'string' || !q.choices[c].trim()) return 'choices tidak boleh kosong.';
    }
    if (
      typeof q.answerIndex !== 'number' ||
      q.answerIndex < 0 ||
      q.answerIndex > 3 ||
      Math.floor(q.answerIndex) !== q.answerIndex
    ) {
      return 'answerIndex harus 0–3.';
    }
  } else {
    if (q.choices !== undefined) {
      if (!Array.isArray(q.choices)) return 'choices isian harus array (boleh kosong).';
      for (let ci = 0; ci < q.choices.length; ci++) {
        if (typeof q.choices[ci] === 'string' && q.choices[ci].trim()) return 'soal isian tidak boleh punya pilihan.';
      }
    }
    if (typeof q.answerText !== 'string') return 'answerText wajib berupa string.';
    const answerTrim = q.answerText.trim();
    if (answerTrim.length < 1) return 'answerText wajib diisi.';
    if (answerTrim.length > 200) return 'answerText maksimal 200 karakter.';
    if (q.alternatives !== undefined) {
      if (!Array.isArray(q.alternatives)) return 'alternatives harus array.';
      for (let a = 0; a < q.alternatives.length; a++) {
        if (typeof q.alternatives[a] !== 'string' || !q.alternatives[a].trim()) return 'alternatives berisi varian kosong.';
        if (q.alternatives[a].trim().length > 200) return 'alternatives maksimal 200 karakter per varian.';
      }
    }
  }

  if (typeof q.explanation !== 'string' || q.explanation.trim().length < 3) return 'explanation wajib diisi.';
  if (!Array.isArray(q.sourceIds) || q.sourceIds.length < 1) return 'sourceIds minimal 1.';
  for (let s = 0; s < q.sourceIds.length; s++) {
    if (typeof q.sourceIds[s] !== 'string' || !knownSources.has(q.sourceIds[s])) {
      return 'sourceIds berisi id sumber yang tidak dikenal: ' + q.sourceIds[s];
    }
  }
  if (typeof q.sourceLocator !== 'string' || q.sourceLocator.trim().length < 3) return 'sourceLocator wajib diisi.';
  if (typeof q.cp_ref !== 'string' || !q.cp_ref.trim()) return 'cp_ref wajib diisi.';
  if (typeof q.atp_goal_id !== 'string' || !q.atp_goal_id.trim()) return 'atp_goal_id wajib diisi.';
  if (q.reviewStatus !== undefined) {
    if (typeof q.reviewStatus !== 'string' || REVIEW_STATUS.indexOf(q.reviewStatus as (typeof REVIEW_STATUS)[number]) < 0) {
      return 'reviewStatus tidak valid.';
    }
  }
  if (q.learnerAvailability !== undefined) {
    if (typeof q.learnerAvailability !== 'string' || ['available', 'hidden'].indexOf(q.learnerAvailability) < 0) {
      return 'learnerAvailability tidak valid.';
    }
  }
  if (q.cluster !== undefined && q.cluster !== null) {
    if (typeof q.cluster !== 'string') return 'cluster harus string kosong, "bebas", atau "erlangga".';
    if (['', 'bebas', 'erlangga'].indexOf(q.cluster) < 0) return 'cluster harus salah satu dari: "", "bebas", "erlangga".';
  }
  return null;
}

function asSoalDraft(value: unknown): SoalDraft {
  const q = value as Record<string, unknown>;
  const typeRaw = q.type === undefined || q.type === null ? 'multiple-choice' : q.type;
  const type = typeRaw === 'isian' ? 'isian' : 'multiple-choice';
  const choices = Array.isArray(q.choices) ? q.choices.map((item) => String(item)) : [];
  const alternatives = Array.isArray(q.alternatives) ? q.alternatives.map((item) => String(item)) : [];
  const answerIndex =
    type === 'multiple-choice' && typeof q.answerIndex === 'number' ? q.answerIndex : undefined;

  return {
    id: asString(q.id),
    subjectId: asString(q.subjectId),
    topicId: asString(q.topicId),
    type,
    stem: asString(q.stem),
    choices,
    answerIndex,
    answerText: asString(q.answerText),
    alternatives,
    explanation: asString(q.explanation),
    sourceIds: Array.isArray(q.sourceIds) ? q.sourceIds.map((item) => String(item)) : [],
    sourceLocator: asString(q.sourceLocator),
    cp_ref: asString(q.cp_ref),
    atp_goal_id: asString(q.atp_goal_id),
    difficulty: asString(q.difficulty),
    ai_metadata: asString(q.ai_metadata),
    reviewStatus: asString(q.reviewStatus),
    learnerAvailability: asString(q.learnerAvailability),
    cluster: asString(q.cluster)
  };
}

function questionToRow(q: SoalDraft, createdByRole: string, version: number): BankSoalRow {
  const isPG = q.type === 'multiple-choice';
  const aiMetadata =
    typeof q.ai_metadata === 'string' && q.ai_metadata.trim() !== '' ? JSON.stringify(q.ai_metadata) : null;
  return {
    id: q.id,
    subject_id: q.subjectId,
    topic_id: q.topicId,
    type: q.type,
    stem: q.stem,
    choices: JSON.stringify(Array.isArray(q.choices) ? q.choices : []),
    answer_index: isPG && typeof q.answerIndex === 'number' ? q.answerIndex : null,
    explanation: q.explanation,
    source_ids: JSON.stringify(q.sourceIds),
    source_locator: q.sourceLocator,
    cp_ref: q.cp_ref,
    atp_goal_id: q.atp_goal_id,
    difficulty: q.difficulty.trim() !== '' ? q.difficulty : 'belum dinilai',
    created_by_role: createdByRole,
    ai_metadata: aiMetadata,
    review_status: q.reviewStatus.trim() !== '' ? q.reviewStatus : 'needs_teacher_review',
    learner_availability: q.learnerAvailability.trim() !== '' ? q.learnerAvailability : 'available',
    version,
    cluster: q.cluster ?? '',
    answer_text: typeof q.answerText === 'string' ? q.answerText : '',
    alternatives: JSON.stringify(Array.isArray(q.alternatives) ? q.alternatives : [])
  };
}

async function fetchSourceIdSet(): Promise<Set<string>> {
  const res = await query<{ id: string }>('SELECT id FROM indeks_sumber');
  return new Set(res.rows.map((row) => String(row.id)));
}

async function fetchSourceIdSetFromClient(client: PoolClient): Promise<Set<string>> {
  const res = await client.query<{ id: string }>('SELECT id FROM indeks_sumber');
  return new Set(res.rows.map((row) => String(row.id)));
}

async function setLocalLockTimeout(client: PoolClient): Promise<void> {
  await client.query("SET LOCAL lock_timeout = '10s'");
}

async function bankIdExists(client: PoolClient, id: string): Promise<boolean> {
  const res = await client.query<{ exists: boolean }>('SELECT EXISTS(SELECT 1 FROM bank_soal WHERE id = $1) AS "exists"', [id]);
  return res.rows[0]?.exists ?? false;
}

const ALL_SOAL_COLUMNS = `
  id, subject_id, topic_id, type, stem, choices, answer_index, explanation,
  source_ids, source_locator, cp_ref, atp_goal_id, difficulty, created_by_role,
  ai_metadata, review_status, learner_availability, version, cluster, answer_text, alternatives
`;

function rowToQuestion(row: BankSoalRow, canSeeKey: boolean): Record<string, unknown> {
  const rowType = String(row.type || 'multiple-choice');
  const question: Record<string, unknown> = {
    id: String(row.id),
    subjectId: String(row.subject_id),
    topicId: String(row.topic_id),
    type: rowType,
    stem: String(row.stem ?? ''),
    explanation: String(row.explanation ?? ''),
    sourceIds: parseSourceIds(row.source_ids),
    sourceLocator: String(row.source_locator ?? ''),
    cp_ref: String(row.cp_ref ?? ''),
    atp_goal_id: String(row.atp_goal_id ?? ''),
    difficulty: String(row.difficulty ?? ''),
    created_by_role: String(row.created_by_role ?? ''),
    ai_metadata: unwrapAiMetadata(row.ai_metadata),
    reviewStatus: String(row.review_status),
    learnerAvailability: String(row.learner_availability),
    version: Number(row.version) || 1,
    cluster: String(row.cluster ?? '')
  };

  if (rowType === 'isian') {
    question.choices = [];
    if (canSeeKey) {
      question.answerText = String(row.answer_text ?? '');
      question.alternatives = parseAlternatives(row.alternatives);
    }
  } else {
    question.choices = parseChoices(row.choices) ?? [];
    if (canSeeKey) {
      question.answerIndex = row.answer_index === null ? 0 : Number(row.answer_index);
    }
  }

  return question;
}

function oldRowToRawForMerge(row: BankSoalRow): Record<string, unknown> {
  const type = row.type;
  const isPG = type === 'multiple-choice';
  return {
    id: row.id,
    subjectId: row.subject_id,
    topicId: row.topic_id,
    type: type,
    stem: row.stem,
    choices: isPG ? (parseChoices(row.choices) ?? []) : [],
    answerIndex: isPG ? (row.answer_index === null ? undefined : Number(row.answer_index)) : undefined,
    answerText: row.answer_text ?? '',
    alternatives: parseAlternatives(row.alternatives),
    explanation: row.explanation ?? '',
    sourceIds: parseSourceIds(row.source_ids),
    sourceLocator: row.source_locator ?? '',
    cp_ref: row.cp_ref ?? '',
    atp_goal_id: row.atp_goal_id ?? '',
    difficulty: row.difficulty ?? '',
    ai_metadata: unwrapAiMetadata(row.ai_metadata),
    reviewStatus: row.review_status ?? '',
    learnerAvailability: row.learner_availability ?? '',
    cluster: row.cluster ?? ''
  };
}

function mergeUpdateRaw(q: Record<string, unknown>, old: Record<string, unknown>): Record<string, unknown> {
  return {
    id: q.id,
    subjectId: q.subjectId !== undefined ? q.subjectId : old.subjectId,
    topicId: q.topicId !== undefined ? q.topicId : old.topicId,
    type: q.type !== undefined ? q.type : old.type,
    stem: q.stem !== undefined ? q.stem : old.stem,
    choices: q.choices !== undefined ? q.choices : old.choices,
    answerIndex: q.answerIndex !== undefined ? q.answerIndex : old.answerIndex,
    explanation: q.explanation !== undefined ? q.explanation : old.explanation,
    sourceIds: q.sourceIds !== undefined ? q.sourceIds : old.sourceIds,
    sourceLocator: q.sourceLocator !== undefined ? q.sourceLocator : old.sourceLocator,
    cp_ref: q.cp_ref !== undefined ? q.cp_ref : old.cp_ref,
    atp_goal_id: q.atp_goal_id !== undefined ? q.atp_goal_id : old.atp_goal_id,
    difficulty: q.difficulty !== undefined ? q.difficulty : old.difficulty,
    ai_metadata: q.ai_metadata !== undefined ? q.ai_metadata : old.ai_metadata,
    reviewStatus: q.reviewStatus !== undefined ? q.reviewStatus : old.reviewStatus,
    learnerAvailability: q.learnerAvailability !== undefined ? q.learnerAvailability : old.learnerAvailability,
    cluster: q.cluster !== undefined ? q.cluster : old.cluster,
    answerText: q.answerText !== undefined ? q.answerText : old.answerText,
    alternatives: q.alternatives !== undefined ? q.alternatives : old.alternatives
  };
}

async function insertSoal(client: PoolClient, q: SoalDraft, createdByRole: string, version: number): Promise<void> {
  const row = questionToRow(q, createdByRole, version);
  await client.query(
    `INSERT INTO bank_soal (
      id, subject_id, topic_id, type, stem, choices, answer_index, explanation,
      source_ids, source_locator, cp_ref, atp_goal_id, difficulty, created_by_role,
      ai_metadata, review_status, learner_availability, version, cluster, answer_text, alternatives
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21
    )`,
    [
      row.id,
      row.subject_id,
      row.topic_id,
      row.type,
      row.stem,
      row.choices,
      row.answer_index,
      row.explanation,
      row.source_ids,
      row.source_locator,
      row.cp_ref,
      row.atp_goal_id,
      row.difficulty,
      row.created_by_role,
      row.ai_metadata,
      row.review_status,
      row.learner_availability,
      row.version,
      row.cluster,
      row.answer_text,
      row.alternatives
    ]
  );
}

async function updateSoal(client: PoolClient, row: BankSoalRow): Promise<void> {
  await client.query(
    `UPDATE bank_soal SET
      subject_id = $2,
      topic_id = $3,
      type = $4,
      stem = $5,
      choices = $6,
      answer_index = $7,
      explanation = $8,
      source_ids = $9,
      source_locator = $10,
      cp_ref = $11,
      atp_goal_id = $12,
      difficulty = $13,
      created_by_role = $14,
      ai_metadata = $15,
      review_status = $16,
      learner_availability = $17,
      version = $18,
      cluster = $19,
      answer_text = $20,
      alternatives = $21
    WHERE id = $1`,
    [
      row.id,
      row.subject_id,
      row.topic_id,
      row.type,
      row.stem,
      row.choices,
      row.answer_index,
      row.explanation,
      row.source_ids,
      row.source_locator,
      row.cp_ref,
      row.atp_goal_id,
      row.difficulty,
      row.created_by_role,
      row.ai_metadata,
      row.review_status,
      row.learner_availability,
      row.version,
      row.cluster,
      row.answer_text,
      row.alternatives
    ]
  );
}

function busyGuard(e: unknown): ApiEnvelope | null {
  if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
  return null;
}

async function adminQuestionsList(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['orang_tua', 'guru', 'pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const canSeeKey = auth.ctx.session.peran === 'guru' || auth.ctx.session.peran === 'pemilik_admin';

  let clusterFilter = '';
  if (body.cluster !== undefined && body.cluster !== null && body.cluster !== '') {
    const c = String(body.cluster).toLowerCase();
    if (c !== 'erlangga' && c !== 'bebas') return err('VALIDATION', 'cluster harus "erlangga" atau "bebas".');
    clusterFilter = c;
  }

  const where: string[] = [];
  const params: unknown[] = [];

  const addFilter = (column: string, value: unknown): void => {
    if (value !== undefined && value !== null && value !== '') {
      where.push(`${column} = $${params.length + 1}`);
      params.push(String(value));
    }
  };

  addFilter('subject_id', body.subjectId);
  addFilter('topic_id', body.topicId);
  addFilter('review_status', body.reviewStatus);
  if (clusterFilter) {
    where.push(`(CASE WHEN cluster IS NULL OR cluster = '' THEN 'bebas' ELSE lower(trim(cluster)) END) = $${params.length + 1}`);
    params.push(clusterFilter);
  }

  const sql = `SELECT ${ALL_SOAL_COLUMNS} FROM bank_soal${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY id ASC`;
  const res = await query<BankSoalRow>(sql, params);
  const questions = res.rows.map((row) => rowToQuestion(row, canSeeKey));
  return ok({ questions });
}

async function adminQuestionsCreate(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['orang_tua', 'guru', 'pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const q = body.question;
  const knownSources = await fetchSourceIdSet();
  const vErr = validateQuestion(q, false, knownSources);
  if (vErr) return err('VALIDATION', vErr);

  try {
    return await withTransaction(async (client) => {
      await setLocalLockTimeout(client);
      const id = (q as Record<string, unknown>).id as string;
      if (await bankIdExists(client, id)) return err('CONFLICT', 'id sudah dipakai.');
      const draft = asSoalDraft(q);
      await insertSoal(client, draft, roleToCreator(auth.ctx.session.peran), 1);
      await auditTx(client, auth.ctx.session.username, 'soal_dibuat', draft.id + ' (' + draft.topicId + ')');
      return ok({ id: draft.id, version: 1 });
    });
  } catch (e) {
    const busy = busyGuard(e);
    if (busy) return busy;
    throw e;
  }
}

async function adminQuestionsUpdate(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['guru', 'pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const q = body.question;
  if (!isRecord(q) || typeof q.id !== 'string' || !q.id) return err('VALIDATION', 'question.id wajib diisi.');

  try {
    return await withTransaction(async (client) => {
      await setLocalLockTimeout(client);
      const oldRes = await client.query<BankSoalRow>(
        `SELECT ${ALL_SOAL_COLUMNS} FROM bank_soal WHERE id = $1`,
        [q.id]
      );
      const oldRow = oldRes.rows[0];
      if (!oldRow) return err('NOT_FOUND', 'Soal tidak ditemukan.');

      const knownSources = await fetchSourceIdSetFromClient(client);
      const full = mergeUpdateRaw(q, oldRowToRawForMerge(oldRow));
      const vErr = validateQuestion(full, true, knownSources);
      if (vErr) return err('VALIDATION', vErr);

      const draft = asSoalDraft(full);
      const newVersion = (Number(oldRow.version) || 1) + 1;
      const creator = String(oldRow.created_by_role || roleToCreator(auth.ctx.session.peran));
      await updateSoal(client, questionToRow(draft, creator, newVersion));
      await auditTx(client, auth.ctx.session.username, 'soal_diubah', draft.id + ' -> v' + newVersion);
      return ok({ id: draft.id, version: newVersion });
    });
  } catch (e) {
    const busy = busyGuard(e);
    if (busy) return busy;
    throw e;
  }
}

async function adminImport(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['orang_tua', 'guru', 'pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const list = body.questions;
  if (!Array.isArray(list) || list.length < 1) return err('VALIDATION', 'questions harus array berisi minimal 1 soal.');
  if (list.length > MAX_IMPORT) return err('VALIDATION', 'Maksimal ' + MAX_IMPORT + ' soal per impor.');

  try {
    return await withTransaction(async (client) => {
      await setLocalLockTimeout(client);
      const knownSources = await fetchSourceIdSetFromClient(client);
      const existingRes = await client.query<{ id: string }>('SELECT id FROM bank_soal');
      const existingIds = new Set(existingRes.rows.map((row) => row.id));

      const seen = new Set<string>();
      const errors: { index: number; id: string | null; reason: string }[] = [];
      let accepted = 0;

      for (let i = 0; i < list.length; i++) {
        const q = list[i];
        if (isRecord(q) && typeof q.id === 'string' && seen.has(q.id)) {
          errors.push({ index: i, id: q.id, reason: 'id duplikat dalam berkas impor.' });
          continue;
        }
        if (isRecord(q) && typeof q.id === 'string') seen.add(q.id);

        const vErr = validateQuestion(q, false, knownSources, existingIds);
        if (vErr) {
          errors.push({ index: i, id: isRecord(q) && typeof q.id === 'string' ? q.id : null, reason: vErr });
          continue;
        }

        const draft = asSoalDraft(q);
        await insertSoal(client, draft, roleToCreator(auth.ctx.session.peran), 1);
        accepted++;
      }

      await auditTx(
        client,
        auth.ctx.session.username,
        'soal_diimpor',
        'diterima ' + accepted + ', ditolak ' + errors.length + ' dari ' + list.length
      );
      return ok({ accepted, rejected: errors.length, errors });
    });
  } catch (e) {
    const busy = busyGuard(e);
    if (busy) return busy;
    throw e;
  }
}

async function adminReview(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['guru', 'pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const topicId = body.topicId;
  const status = body.status;
  if (typeof topicId !== 'string' || !TOPICS.some((t) => t.id === topicId)) {
    return err('VALIDATION', 'topicId tidak dikenal.');
  }
  if (TOPIC_REVIEW_STATUS.indexOf(status as (typeof TOPIC_REVIEW_STATUS)[number]) < 0) {
    return err('VALIDATION', 'status harus salah satu: ' + TOPIC_REVIEW_STATUS.join(', ') + '.');
  }
  const catatan = typeof body.catatan === 'string' ? body.catatan : '';

  try {
    return await withTransaction(async (client) => {
      await setLocalLockTimeout(client);
      const existing = await client.query<{ id: number }>('SELECT id FROM tinjauan WHERE topic_id = $1', [topicId]);
      if (existing.rows.length === 0) {
        await client.query(
          'INSERT INTO tinjauan (topic_id, status, peninjau, tanggal, catatan) VALUES ($1,$2,$3,NOW(),$4)',
          [topicId, status, auth.ctx.session.username, catatan]
        );
      } else {
        await client.query(
          'UPDATE tinjauan SET status = $2, peninjau = $3, tanggal = NOW(), catatan = $4 WHERE topic_id = $1',
          [topicId, status, auth.ctx.session.username, catatan]
        );
      }
      await auditTx(client, auth.ctx.session.username, 'tinjauan_topik', topicId + ' -> ' + status);
      return ok({ topicId: topicId, status: status });
    });
  } catch (e) {
    const busy = busyGuard(e);
    if (busy) return busy;
    throw e;
  }
}

export function bankSeq(n: number): string {
  let s = String(n);
  while (s.length < 3) s = '0' + s;
  return s;
}

export function bankTopicIdFromBab(mapel: string, bab: unknown): string | null {
  const cfg = BANK_TOPIC_MAP[mapel];
  if (!cfg) return null;
  const m = /^\s*bab\s+([0-9]+)\b/i.exec(String(bab === null || bab === undefined ? '' : bab));
  if (!m) return null;
  const num = Number(m[1]);
  return cfg.topics[String(num)] ?? null;
}

export function bankReviewStatus(status: unknown): string {
  return String(status) === 'lolos' ? 'approved' : 'needs_teacher_review';
}

export function bankAnswerIndex(value: unknown): number {
  if (typeof value !== 'string') return -1;
  const v = value.trim().toUpperCase();
  if (v === 'A') return 0;
  if (v === 'B') return 1;
  if (v === 'C') return 2;
  if (v === 'D') return 3;
  return -1;
}

export function mapBankQuestionRepo(raw: unknown, mapel: string, topicId: string, seq: number): BankMapResult {
  const cfg = BANK_TOPIC_MAP[mapel];
  if (!cfg) return { question: null, id: null, reason: BANK_MAPEL_UNSUPPORTED_MSG };
  if (!isRecord(raw) || Array.isArray(raw)) return { question: null, id: null, reason: 'soal bukan objek.' };

  const explicitId =
    typeof raw.id === 'string' && /^[A-Za-z0-9._-]{3,80}$/.test(raw.id.trim()) ? raw.id.trim() : '';
  const id = explicitId || 'erl-' + topicId + '-' + bankSeq(seq);

  const tipeRaw = raw.tipe;
  const tipe = tipeRaw === undefined || tipeRaw === null || tipeRaw === '' ? 'pg' : String(tipeRaw);

  if (tipe === 'isian') {
    if (raw.pilihan !== undefined) {
      if (!Array.isArray(raw.pilihan)) return { question: null, id, reason: 'soal isian tidak boleh punya pilihan.' };
      for (let pi = 0; pi < raw.pilihan.length; pi++) {
        const v = raw.pilihan[pi];
        if (typeof v === 'string' && v.trim()) return { question: null, id, reason: 'soal isian tidak boleh punya pilihan.' };
      }
    }
    if (
      typeof raw.jawaban_benar !== 'string' ||
      !raw.jawaban_benar.trim() ||
      raw.jawaban_benar.trim().length > 200
    ) {
      return { question: null, id, reason: 'jawaban_benar isian kosong/tidak valid.' };
    }

    const altList: string[] = [];
    if (raw.jawaban_alternatif !== undefined) {
      if (!Array.isArray(raw.jawaban_alternatif)) return { question: null, id, reason: 'jawaban_alternatif harus array.' };
      for (let ai = 0; ai < raw.jawaban_alternatif.length; ai++) {
        const v = raw.jawaban_alternatif[ai];
        if (typeof v !== 'string' || !v.trim() || v.trim().length > 200) {
          return { question: null, id, reason: 'jawaban_alternatif berisi varian kosong.' };
        }
        altList.push(v.trim());
      }
    }

    const stemI = typeof raw.pertanyaan === 'string' ? raw.pertanyaan : '';
    if (stemI.trim().length < 5) return { question: null, id, reason: 'pertanyaan kosong/terlalu pendek.' };

    const question: SoalDraft = {
      id,
      subjectId: cfg.subjectId,
      topicId,
      type: 'isian',
      stem: stemI,
      choices: [],
      answerText: raw.jawaban_benar.trim(),
      alternatives: altList,
      explanation: typeof raw.pembahasan === 'string' ? raw.pembahasan : '',
      sourceIds: cfg.sourceIds.slice(),
      sourceLocator: typeof raw.rujukan === 'string' ? raw.rujukan : '',
      cp_ref: cfg.cpRef === 'TOPIC_ID' ? topicId : cfg.cpRef,
      atp_goal_id: topicId,
      difficulty: 'belum dinilai',
      reviewStatus: bankReviewStatus(raw.status),
      learnerAvailability: 'available',
      cluster: 'erlangga'
    };
    return { question, id };
  }

  if (tipe !== 'pg') return { question: null, id, reason: 'tipe soal tidak dikenal.' };

  const pilihan = raw.pilihan;
  if (!Array.isArray(pilihan) || pilihan.length !== 4) return { question: null, id, reason: 'pilihan harus 4 opsi.' };
  const choices: string[] = [];
  for (let i = 0; i < 4; i++) {
    if (typeof pilihan[i] !== 'string') return { question: null, id, reason: 'pilihan harus 4 string.' };
    choices.push(pilihan[i]);
  }

  const answerIndex = bankAnswerIndex(raw.jawaban_benar);
  if (answerIndex < 0) return { question: null, id, reason: 'jawaban_benar bukan huruf A–D.' };

  const stem = typeof raw.pertanyaan === 'string' ? raw.pertanyaan : '';
  if (stem.trim().length < 5) return { question: null, id, reason: 'pertanyaan kosong/terlalu pendek.' };

  const question: SoalDraft = {
    id,
    subjectId: cfg.subjectId,
    topicId,
    type: 'multiple-choice',
    stem,
    choices,
    answerIndex,
    explanation: typeof raw.pembahasan === 'string' ? raw.pembahasan : '',
    sourceIds: cfg.sourceIds.slice(),
    sourceLocator: typeof raw.rujukan === 'string' ? raw.rujukan : '',
    cp_ref: cfg.cpRef === 'TOPIC_ID' ? topicId : cfg.cpRef,
    atp_goal_id: topicId,
    difficulty: 'belum dinilai',
    reviewStatus: bankReviewStatus(raw.status),
    learnerAvailability: 'available',
    cluster: 'erlangga'
  };
  return { question, id };
}

async function adminPullBank(body: Record<string, unknown>, opts?: AdminSoalOpts): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const mapel = typeof body.mapel === 'string' ? body.mapel.trim().toLowerCase() : '';
  if (BANK_SUPPORTED_MAPEL.indexOf(mapel) < 0) return err('VALIDATION', BANK_MAPEL_UNSUPPORTED_MSG);

  const url = BANK_REPO_BASE + mapel + '.json';
  try {
    const host = new URL(url).hostname;
    if (host !== 'raw.githubusercontent.com') return err('VALIDATION', 'URL bank soal tidak valid.');
  } catch {
    return err('VALIDATION', 'URL bank soal tidak valid.');
  }

  const fetchImpl = opts?.fetch ?? fetch;
  let text = '';
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(60_000) });
    if (res.status !== 200) return err('INVALID', 'Gagal mengambil bank soal dari repo (HTTP ' + res.status + ').');
    text = await res.text();
  } catch (e) {
    return err('INVALID', 'Gagal mengambil bank soal dari repo: ' + (e instanceof Error ? e.message : String(e)));
  }

  let list: unknown[] | null = null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (Array.isArray(parsed)) list = parsed;
    else if (isRecord(parsed) && Array.isArray(parsed.questions)) list = parsed.questions;
  } catch {
    list = null;
  }
  if (!Array.isArray(list)) return err('INVALID', 'Isi repo bukan array soal atau objek {questions: [...]}.');

  const total = list.length;
  const deadlineMs = opts?.deadlineMs ?? BANK_PULL_DEADLINE_MS;

  try {
    return await withTransaction(async (client) => {
      await setLocalLockTimeout(client);
      const startedAt = Date.now();
      const knownSources = await fetchSourceIdSetFromClient(client);
      const existingRes = await client.query<{ id: string; stem: string }>('SELECT id, stem FROM bank_soal');
      const idSet = new Set(existingRes.rows.map((row) => row.id));
      const stemSet = new Set(existingRes.rows.map((row) => normalizeStemKey(row.stem)).filter(Boolean));

      const seqPerTopic: Record<string, number> = {};
      const errors: { index: number; id: string | null; reason: string }[] = [];
      let ditambah = 0;
      let sudahAda = 0;
      let ditolak = 0;
      let selesai = true;
      let diproses = 0;
      const creator = roleToCreator(auth.ctx.session.peran);

      for (let i = 0; i < total; i++) {
        if (Date.now() - startedAt >= deadlineMs) {
          selesai = false;
          break;
        }
        diproses = i + 1;

        const raw = list[i];
        if (!isRecord(raw) || Array.isArray(raw)) {
          ditolak++;
          if (errors.length < BANK_MAX_ERRORS) errors.push({ index: i, id: null, reason: 'soal bukan objek.' });
          continue;
        }

        const topicId = bankTopicIdFromBab(mapel, raw.bab);
        if (!topicId) {
          ditolak++;
          if (errors.length < BANK_MAX_ERRORS) {
            errors.push({
              index: i,
              id: null,
              reason: 'nomor bab tidak dikenal pada "' + String(raw.bab === null || raw.bab === undefined ? '' : raw.bab) + '".'
            });
          }
          continue;
        }

        seqPerTopic[topicId] = (seqPerTopic[topicId] || 0) + 1;
        const mapped = mapBankQuestionRepo(raw, mapel, topicId, seqPerTopic[topicId]);
        if (!mapped.question) {
          ditolak++;
          if (errors.length < BANK_MAX_ERRORS) {
            errors.push({ index: i, id: mapped.id ?? null, reason: mapped.reason });
          }
          continue;
        }

        const question = mapped.question;
        const stemKey = normalizeStemKey(question.stem);
        if (idSet.has(question.id) || (stemKey && stemSet.has(stemKey))) {
          sudahAda++;
          continue;
        }

        const vErr = validateQuestion(question, false, knownSources, idSet);
        if (vErr) {
          if (vErr === 'id sudah dipakai.') {
            sudahAda++;
          } else {
            ditolak++;
            if (errors.length < BANK_MAX_ERRORS) errors.push({ index: i, id: mapped.id ?? null, reason: vErr });
          }
          continue;
        }

        await insertSoal(client, question, creator, 1);
        idSet.add(question.id);
        if (stemKey) stemSet.add(stemKey);
        ditambah++;
      }

      const sisa = selesai ? 0 : total - diproses;
      await auditTx(
        client,
        auth.ctx.session.username,
        'soal_ditarik_bank',
        mapel + ': ditambah ' + ditambah + ', sudah ada ' + sudahAda + ', ditolak ' + ditolak + ' dari ' + total
      );
      return ok({ mapel, total, ditambah, sudahAda, ditolak, errors, selesai, sisa });
    });
  } catch (e) {
    const busy = busyGuard(e);
    if (busy) return busy;
    throw e;
  }
}

export const adminSoalHandlers: Record<
  AdminSoalAction,
  (body: Record<string, unknown>, opts?: AdminSoalOpts) => Promise<ApiEnvelope>
> = {
  'admin.questions.list': adminQuestionsList,
  'admin.questions.create': adminQuestionsCreate,
  'admin.questions.update': adminQuestionsUpdate,
  'admin.import': adminImport,
  'admin.review': adminReview,
  'admin.pullBank': adminPullBank
};
