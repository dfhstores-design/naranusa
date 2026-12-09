import { ok, err, type ApiEnvelope } from '../errors.ts';
import { query, withTransaction } from '../db.ts';
import { requireAuth, getAkun } from '../auth.ts';
import { SUBJECT_IDS, TOPICS } from '../data/topics.ts';
import { SUBJECTS } from '../data/subjects.ts';
import {
  isianJawabanBenar,
  parseChoices,
  parseSourceIds,
  parseAlternatives,
} from './latihan.ts';

export type LatihanIntiAction =
  | 'subjects.list'
  | 'topics.list'
  | 'questions.forTopic'
  | 'answers.submit'
  | 'progress.get';

export interface RiwayatBaris {
  question_id: string;
  benar: boolean | number | string;
  dijawab_pada: string;
}

/**
 * Normalisasi cluster ala GAS normalizeCluster_.
 * Kosong/null -> 'bebas'; selainnya trim + lowercase apa adanya.
 */
export function normalizeCluster(v: unknown): string {
  const s = String(v == null ? '' : v).trim().toLowerCase();
  return s === '' ? 'bebas' : s;
}

export function akunClusterCounts(
  key: string,
  counts: Record<string, { bebas: number; erlangga: number } | undefined>,
): { bebas: number; erlangga: number } {
  const c = counts[key];
  if (!c) return { bebas: 0, erlangga: 0 };
  return { bebas: c.bebas || 0, erlangga: c.erlangga || 0 };
}

/**
 * Versi murni dari riwayatSudahBenar_ GAS.
 * Menerima baris riwayat (tanpa diurutkan) dan mengembalikan daftar questionId
 * yang hasil terakhirnya benar, diurutkan waktuBenar menaik (paling lama dulu).
 */
export function sudahBenarDariRiwayat(rows: RiwayatBaris[]): string[] {
  const peta = new Map<string, { benarTerakhir: 0 | 1; waktuBenar: string }>();
  for (const r of rows) {
    const qid = String(r.question_id ?? '');
    if (!qid) continue;
    const benarVal = Number(r.benar) === 1 ? 1 as const : 0 as const;
    const waktu = String(r.dijawab_pada ?? '');
    if (benarVal === 1) {
      peta.set(qid, { benarTerakhir: 1, waktuBenar: waktu });
    } else {
      const existing = peta.get(qid);
      peta.set(qid, { benarTerakhir: 0, waktuBenar: existing ? existing.waktuBenar : '' });
    }
  }

  const hasil: { id: string; waktu: string }[] = [];
  for (const [qid, data] of peta) {
    if (data.benarTerakhir === 1) {
      hasil.push({ id: qid, waktu: data.waktuBenar });
    }
  }
  hasil.sort((a, b) => {
    if (a.waktu < b.waktu) return -1;
    if (a.waktu > b.waktu) return 1;
    return 0;
  });
  return hasil.map((x) => x.id);
}

function normalizeUsername(u: unknown): string {
  if (typeof u !== 'string') return '';
  return u.trim().toLowerCase().replace(/\s+/g, ' ');
}

function isoString(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function isBusyError(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code;
  return code === '55P03';
}

function parseAlternativesDb(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v
      .filter((item): item is string => typeof item === 'string')
      .map(String);
  }
  if (typeof v === 'string') {
    return parseAlternatives(v);
  }
  return [];
}

async function waliPunyaMurid(pemegang: string, murid: string): Promise<boolean> {
  const p = normalizeUsername(pemegang);
  const m = normalizeUsername(murid);
  if (!p || !m) return false;
  const res = await query('SELECT 1 FROM wali_murid WHERE pemegang = $1 AND murid = $2', [p, m]);
  return (res.rowCount ?? 0) > 0;
}

const CLUSTER_NORM = "CASE WHEN trim(coalesce(cluster,'')) = '' THEN 'bebas' ELSE lower(cluster) END";

async function subjectsList(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, null);
  if (!auth.ok) return err(auth.code, auth.message);

  const res = await query<{
    subject_id: string;
    total: string | number;
    bebas: string | number;
    erlangga: string | number;
  }>(
    `SELECT subject_id,
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE cluster_norm = 'erlangga') AS erlangga,
            COUNT(*) FILTER (WHERE cluster_norm <> 'erlangga') AS bebas
     FROM (
       SELECT subject_id,
              ${CLUSTER_NORM} AS cluster_norm
       FROM bank_soal
       WHERE learner_availability = 'available'
         AND review_status IS DISTINCT FROM 'rejected'
     ) t
     GROUP BY subject_id`,
  );

  const counts = new Map<string, { soalTersedia: number; soalBebas: number; soalErlangga: number }>();
  for (const row of res.rows) {
    const total = Number(row.total) || 0;
    const erlangga = Number(row.erlangga) || 0;
    const bebas = Number(row.bebas) || 0;
    counts.set(row.subject_id, { soalTersedia: total, soalBebas: bebas, soalErlangga: erlangga });
  }

  const subjects = SUBJECTS.map((s) => {
    const c = counts.get(s.id) ?? { soalTersedia: 0, soalBebas: 0, soalErlangga: 0 };
    return {
      id: s.id,
      name: s.name,
      shortName: s.shortName,
      icon: s.icon,
      color: s.color,
      tint: s.tint,
      description: s.description,
      soalTersedia: c.soalTersedia,
      soalBebas: c.soalBebas,
      soalErlangga: c.soalErlangga,
    };
  });

  return ok({ subjects });
}

async function topicsList(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, null);
  if (!auth.ok) return err(auth.code, auth.message);

  const subjectId = body.subjectId;
  if (typeof subjectId !== 'string' || !SUBJECT_IDS.includes(subjectId)) {
    return err('VALIDATION', 'subjectId tidak valid.');
  }

  const res = await query<{
    topic_id: string;
    total: string | number;
    bebas: string | number;
    erlangga: string | number;
  }>(
    `SELECT topic_id,
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE cluster_norm = 'erlangga') AS erlangga,
            COUNT(*) FILTER (WHERE cluster_norm <> 'erlangga') AS bebas
     FROM (
       SELECT topic_id,
              ${CLUSTER_NORM} AS cluster_norm
       FROM bank_soal
       WHERE learner_availability = 'available'
         AND review_status IS DISTINCT FROM 'rejected'
         AND subject_id = $1
     ) t
     GROUP BY topic_id`,
    [subjectId],
  );

  const counts = new Map<string, { soalTersedia: number; soalBebas: number; soalErlangga: number }>();
  for (const row of res.rows) {
    const total = Number(row.total) || 0;
    const erlangga = Number(row.erlangga) || 0;
    const bebas = Number(row.bebas) || 0;
    counts.set(row.topic_id, { soalTersedia: total, soalBebas: bebas, soalErlangga: erlangga });
  }

  const topics = TOPICS.filter((t) => t.subjectId === subjectId).map((t) => {
    const c = counts.get(t.id) ?? { soalTersedia: 0, soalBebas: 0, soalErlangga: 0 };
    return {
      id: t.id,
      subjectId: t.subjectId,
      title: t.title,
      chapter: t.chapter,
      objective: t.objective,
      soalTersedia: c.soalTersedia,
      soalBebas: c.soalBebas,
      soalErlangga: c.soalErlangga,
    };
  });

  return ok({ topics });
}

async function questionsForTopic(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, null);
  if (!auth.ok) return err(auth.code, auth.message);

  const topicId = body.topicId;
  if (typeof topicId !== 'string' || !topicId) {
    return err('VALIDATION', 'topicId wajib diisi.');
  }
  const topicOk = TOPICS.some((t) => t.id === topicId);
  if (!topicOk) {
    return err('NOT_FOUND', 'Topik tidak ditemukan.');
  }

  let clusterFilter: string | null = null;
  if (body.cluster !== undefined && body.cluster !== null && body.cluster !== '') {
    const c = String(body.cluster).toLowerCase();
    if (c !== 'erlangga' && c !== 'bebas') {
      return err('VALIDATION', 'cluster harus "erlangga" atau "bebas".');
    }
    clusterFilter = c;
  }

  const params: unknown[] = [topicId];
  let clusterClause = '';
  if (clusterFilter) {
    clusterClause = ` AND ${CLUSTER_NORM} = $2`;
    params.push(clusterFilter);
  }

  const res = await query<{
    id: string;
    subject_id: string;
    topic_id: string;
    type: string;
    stem: string;
    choices: unknown;
    source_ids: unknown;
    source_locator: string | null;
    cp_ref: string | null;
    atp_goal_id: string | null;
    difficulty: string | null;
    version: string | number | null;
  }>(
    `SELECT id,
            subject_id,
            topic_id,
            type,
            stem,
            choices,
            source_ids,
            source_locator,
            cp_ref,
            atp_goal_id,
            difficulty,
            version
     FROM bank_soal
     WHERE topic_id = $1
       AND learner_availability = 'available'
       AND review_status IS DISTINCT FROM 'rejected'
       ${clusterClause}
     ORDER BY id ASC`,
    params,
  );

  const questions: Record<string, unknown>[] = [];
  for (const row of res.rows) {
    const rowType = String(row.type || 'multiple-choice');
    const sourceIds = parseSourceIds(row.source_ids);
    const version = Number(row.version) || 1;
    const base = {
      id: String(row.id),
      subjectId: String(row.subject_id),
      topicId: String(row.topic_id),
      type: rowType,
      stem: String(row.stem),
      sourceIds,
      sourceLocator: String(row.source_locator || ''),
      cp_ref: String(row.cp_ref || ''),
      atp_goal_id: String(row.atp_goal_id || ''),
      difficulty: String(row.difficulty || ''),
      version,
    };

    if (rowType === 'multiple-choice') {
      const choices = parseChoices(row.choices);
      if (!choices) continue;
      questions.push({ ...base, choices });
    } else if (rowType === 'isian') {
      questions.push({ ...base });
    } else {
      continue;
    }
  }

  const sudahBenarRows = await query<{
    question_id: string;
    benar: boolean | number | string;
    dijawab_pada: Date | string | null;
  }>(
    `SELECT DISTINCT ON (question_id) question_id, benar, dijawab_pada
     FROM riwayat_jawaban
     WHERE username = $1 AND topic_id = $2
     ORDER BY question_id, dijawab_pada DESC, id DESC`,
    [auth.ctx.session.username, topicId],
  );

  const sudahBenar = sudahBenarDariRiwayat(
    sudahBenarRows.rows.map((r) => ({
      question_id: String(r.question_id),
      benar: r.benar,
      dijawab_pada: isoString(r.dijawab_pada),
    })),
  );

  return ok({ questions, sudahBenar });
}

async function answersSubmit(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['murid']);
  if (!auth.ok) return err(auth.code, auth.message);

  const questionId = body.questionId;
  if (typeof questionId !== 'string' || !questionId) {
    return err('VALIDATION', 'questionId wajib diisi.');
  }

  try {
    return await withTransaction(async (client) => {
      // GAS memakai withDocLock_ (kunci global). Di API, satu transaksi + lock_timeout
      // adalah pengganti yang lebih atomik untuk menjaga konsistensi antar-tulis.
      await client.query("SET LOCAL lock_timeout = '10s'");

      const soalRes = await client.query<{
        id: string;
        topic_id: string;
        type: string;
        answer_index: number | string | null;
        answer_text: string | null;
        alternatives: unknown;
        learner_availability: string;
        review_status: string;
      }>(
        `SELECT id,
                topic_id,
                type,
                answer_index,
                answer_text,
                alternatives,
                learner_availability,
                review_status
         FROM bank_soal
         WHERE id = $1`,
        [questionId],
      );

      if ((soalRes.rowCount ?? 0) === 0) {
        return err('NOT_FOUND', 'Soal tidak ditemukan.');
      }

      const row = soalRes.rows[0]!;
      if (
        String(row.learner_availability) !== 'available' ||
        String(row.review_status) === 'rejected'
      ) {
        return err('FORBIDDEN', 'Soal ini tidak tersedia untuk latihan.');
      }

      const rowType = String(row.type || 'multiple-choice');
      let correct: boolean;

      if (rowType === 'multiple-choice') {
        const choice = body.choice;
        if (
          typeof choice !== 'number' ||
          choice < 0 ||
          choice > 3 ||
          !Number.isInteger(choice)
        ) {
          return err('VALIDATION', 'choice harus angka 0–3.');
        }
        correct = choice === Number(row.answer_index);
      } else if (rowType === 'isian') {
        if (body.choice !== undefined) {
          return err('VALIDATION', 'soal isian memakai answer, bukan choice.');
        }
        const answerRaw = body.answer;
        if (typeof answerRaw !== 'string') {
          return err('VALIDATION', 'answer wajib berupa string.');
        }
        if (!answerRaw.trim()) {
          return err('VALIDATION', 'answer tidak boleh kosong.');
        }
        if (answerRaw.length > 200) {
          return err('VALIDATION', 'answer maksimal 200 karakter.');
        }
        const kunci = String(row.answer_text || '');
        const alternatif = parseAlternativesDb(row.alternatives);
        correct = isianJawabanBenar(answerRaw, kunci, alternatif);
      } else {
        return err('VALIDATION', 'type soal tidak dikenal.');
      }

      const topicId = String(row.topic_id);
      const benarInt = correct ? 1 : 0;

      await client.query(
        `INSERT INTO progres (username, topic_id, percobaan, benar, terakhir_pada)
         VALUES ($1, $2, 1, $3, NOW())
         ON CONFLICT (username, topic_id)
         DO UPDATE SET percobaan = progres.percobaan + 1,
                       benar = progres.benar + EXCLUDED.benar,
                       terakhir_pada = NOW()`,
        [auth.ctx.session.username, topicId, benarInt],
      );

      await client.query(
        `INSERT INTO riwayat_jawaban (username, question_id, topic_id, benar, dijawab_pada)
         VALUES ($1, $2, $3, $4, NOW())`,
        [auth.ctx.session.username, questionId, topicId, correct],
      );

      // v13.6.0: feedback ditunda — respons TIDAK membocorkan benar/salah/progres.
      return ok({ recorded: true });
    });
  } catch (e) {
    if (isBusyError(e)) {
      return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    }
    throw e;
  }
}

async function progressGet(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, null);
  if (!auth.ok) return err(auth.code, auth.message);

  let username = auth.ctx.session.username;

  if (body.username && normalizeUsername(body.username) !== username) {
    const peran = auth.ctx.session.peran;
    const target = normalizeUsername(body.username);
    let boleh = false;

    if (peran === 'pemilik_admin') {
      boleh = true;
    } else if (peran === 'orang_tua' || peran === 'guru') {
      boleh = await waliPunyaMurid(username, target);
    }

    if (!boleh) {
      return err('FORBIDDEN', 'Anda hanya boleh melihat progres sendiri.');
    }

    const account = await getAkun(target);
    if (!account) {
      return err('NOT_FOUND', 'Akun tidak ditemukan.');
    }

    username = target;
  }

  const res = await query<{
    username: string;
    topic_id: string;
    percobaan: string | number;
    benar: string | number;
    terakhir_pada: Date | string | null;
  }>(
    `SELECT username, topic_id, percobaan, benar, terakhir_pada
     FROM progres
     WHERE username = $1
     ORDER BY topic_id ASC`,
    [username],
  );

  const progress = res.rows.map((row) => ({
    username: String(row.username),
    topicId: String(row.topic_id),
    percobaan: Number(row.percobaan) || 0,
    benar: Number(row.benar) || 0,
    terakhir_pada: isoString(row.terakhir_pada),
  }));

  return ok({ progress });
}

export const latihanIntiHandlers: Record<
  LatihanIntiAction,
  (b: Record<string, unknown>) => Promise<ApiEnvelope>
> = {
  'subjects.list': subjectsList,
  'topics.list': topicsList,
  'questions.forTopic': questionsForTopic,
  'answers.submit': answersSubmit,
  'progress.get': progressGet,
};
