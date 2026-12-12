// src/lib/server/handlers/tandai.ts
import { ok, err, type ApiEnvelope } from '../errors.ts';
import { query, withTransaction } from '../db.ts';
import { requireAuth } from '../auth.ts';

export type TandaiAction = 'tandai.tambah' | 'tandai.hapus' | 'tandai.list' | 'tandai.saya';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function stringFromRow(row: unknown, key: string): string {
  if (!isObject(row)) return '';
  const value = row[key];
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  return String(value);
}

function getErrorCode(error: unknown): string | undefined {
  if (!isObject(error)) return undefined;
  const code = error['code'];
  return typeof code === 'string' ? code : undefined;
}

function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

async function waliMuridSaya(pemegang: string): Promise<string[]> {
  const result = await query('SELECT murid FROM wali_murid WHERE pemegang = $1', [pemegang]);
  const rows: unknown[] = result.rows as unknown[];
  return rows.map((row) => stringFromRow(row, 'murid'));
}

async function actTandaiTambah(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['murid']);
  if (!auth.ok) return err(auth.code, auth.message);

  const rawQuestionId = body.questionId;
  if (typeof rawQuestionId !== 'string' || !rawQuestionId) {
    return err('VALIDATION', 'questionId wajib diisi.');
  }
  const questionId = rawQuestionId;
  const murid = auth.ctx.session.username;

  try {
    return await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");

      // Penyimpangan yang disengaja dari GAS:
      // GAS hanya mencari Bank_Soal (K4), sehingga id soal K6 selalu NOT_FOUND di GAS.
      // Migrasi 0004 melepas FK tandai_sulit.question_id supaya murid K6 boleh menandai soal sulit.
      // API baru lookup dua tahap: K4 dulu, lalu K6.
      const k4Result = await client.query(
        'SELECT id, topic_id, learner_availability, review_status FROM bank_soal WHERE id = $1',
        [questionId]
      );

      let topicId = '';

      if ((k4Result.rowCount ?? 0) > 0) {
        const row = k4Result.rows[0] as unknown;
        const learnerAvailability = stringFromRow(row, 'learner_availability');
        const reviewStatus = stringFromRow(row, 'review_status');

        if (learnerAvailability !== 'available') {
          return err('FORBIDDEN', 'Soal ini tidak tersedia untuk latihan.');
        }
        if (reviewStatus === 'rejected') {
          return err('FORBIDDEN', 'Soal ini tidak tersedia untuk latihan.');
        }

        topicId = stringFromRow(row, 'topic_id');
      } else {
        const k6Result = await client.query(
          'SELECT id, status, bab FROM bank_soal_kelas6 WHERE id = $1',
          [questionId]
        );

        if ((k6Result.rowCount ?? 0) === 0) {
          return err('NOT_FOUND', 'Soal tidak ditemukan.');
        }

        const row = k6Result.rows[0] as unknown;
        const status = stringFromRow(row, 'status');

        if (status !== 'lolos') {
          return err('FORBIDDEN', 'Soal ini tidak tersedia untuk latihan.');
        }

        topicId = stringFromRow(row, 'bab');
      }

      const existing = await client.query(
        'SELECT 1 FROM tandai_sulit WHERE murid = $1 AND question_id = $2',
        [murid, questionId]
      );

      if ((existing.rowCount ?? 0) > 0) {
        return ok({ ditandai: true, sudahAda: true });
      }

      await client.query(
        'INSERT INTO tandai_sulit (murid, question_id, topic_id) VALUES ($1, $2, $3)',
        [murid, questionId, topicId]
      );

      return ok({ ditandai: true, sudahAda: false });
    });
  } catch (error) {
    if (getErrorCode(error) === '55P03') {
      return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    }
    throw error;
  }
}

async function actTandaiHapus(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['murid']);
  if (!auth.ok) return err(auth.code, auth.message);

  const rawQuestionId = body.questionId;
  if (typeof rawQuestionId !== 'string' || !rawQuestionId) {
    return err('VALIDATION', 'questionId wajib diisi.');
  }
  const questionId = rawQuestionId;
  const murid = auth.ctx.session.username;

  try {
    return await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");

      const result = await client.query(
        'DELETE FROM tandai_sulit WHERE murid = $1 AND question_id = $2',
        [murid, questionId]
      );

      if ((result.rowCount ?? 0) === 0) {
        return err('NOT_FOUND', 'Tanda tidak ditemukan.');
      }

      return ok({ dihapus: true, questionId });
    });
  } catch (error) {
    if (getErrorCode(error) === '55P03') {
      return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    }
    throw error;
  }
}

async function actTandaiList(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['orang_tua', 'guru', 'pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const peran = auth.ctx.session.peran;
  const username = auth.ctx.session.username;

  const rawTopicId = body.topicId;
  const filterTopicId = typeof rawTopicId === 'string' && rawTopicId ? rawTopicId : '';

  const rawQuestionId = body.questionId;
  const filterQuestionId = typeof rawQuestionId === 'string' && rawQuestionId ? rawQuestionId : '';

  const rawMurid = body.murid;
  const filterMurid = typeof rawMurid === 'string' && rawMurid ? normalizeUsername(rawMurid) : '';

  let izinMurid: string[] | null = null;

  if (peran === 'orang_tua') {
    const muridSaya = await waliMuridSaya(normalizeUsername(username));

    if (filterMurid) {
      if (!muridSaya.includes(filterMurid)) {
        return err('FORBIDDEN', 'Murid ini bukan tanggungan Anda.');
      }
      izinMurid = [filterMurid];
    } else {
      izinMurid = muridSaya;
    }
  }

  const result = await query(
    'SELECT murid, question_id, topic_id FROM tandai_sulit ORDER BY ditandai_pada ASC',
    []
  );

  const rows: unknown[] = result.rows as unknown[];

  type GrupTandai = {
    questionId: string;
    topicId: string;
    jumlah: number;
    murid: string[];
  };

  const perSoal = new Map<string, GrupTandai>();

  for (const row of rows) {
    const m = stringFromRow(row, 'murid');
    const q = stringFromRow(row, 'question_id');
    const t = stringFromRow(row, 'topic_id');

    if (filterTopicId && t !== filterTopicId) continue;
    if (filterQuestionId && q !== filterQuestionId) continue;
    if (filterMurid && m !== filterMurid) continue;
    if (izinMurid !== null && !izinMurid.includes(m)) continue;

    let grup = perSoal.get(q);
    if (!grup) {
      grup = { questionId: q, topicId: t, jumlah: 0, murid: [] };
      perSoal.set(q, grup);
    }

    grup.jumlah += 1;
    if (!grup.murid.includes(m)) {
      grup.murid.push(m);
    }
  }

  const tandai = Array.from(perSoal.values()).sort((a, b) => {
    if (b.jumlah !== a.jumlah) return b.jumlah - a.jumlah;
    return a.questionId < b.questionId ? -1 : a.questionId > b.questionId ? 1 : 0;
  });

  return ok({ tandai });
}


// Arsip tanda milik murid sendiri (perbaikan beta tester 12 Des 2026):
// sebelumnya murid tidak bisa membaca tandanya kembali, jadi tanda terlihat
// hilang setiap sesi baru dan arsipnya tidak ketemu.
async function actTandaiSaya(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['murid']);
  if (!auth.ok) return err(auth.code, auth.message);
  const result = await query(
    'SELECT question_id, topic_id FROM tandai_sulit WHERE murid = $1 ORDER BY ditandai_pada ASC',
    [auth.ctx.session.username]
  );
  const rows: unknown[] = result.rows as unknown[];
  return ok({
    tandai: rows.map((row) => ({
      questionId: stringFromRow(row, 'question_id'),
      topicId: stringFromRow(row, 'topic_id'),
    })),
  });
}

export const tandaiHandlers: Record<TandaiAction, (body: Record<string, unknown>) => Promise<ApiEnvelope>> = {
  'tandai.tambah': actTandaiTambah,
  'tandai.hapus': actTandaiHapus,
  'tandai.list': actTandaiList,
  'tandai.saya': actTandaiSaya,
};
