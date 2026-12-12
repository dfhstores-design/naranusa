// tests/tandai.test.mjs
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { tandaiHandlers } from '../src/lib/server/handlers/tandai.ts';
import { query, hashPasswordBaru } from '../src/lib/server/auth.ts';
import { authLogin } from '../src/lib/server/handlers/auth.ts';

process.env.NARANUSA_PEPPER = 'PEPPER-UJI';
if (!process.env.DB_SCHEMA) process.env.DB_SCHEMA = 'naranusa_staging';

const dbSchema = process.env.DB_SCHEMA;
const productionSchema = dbSchema === 'naranusa';
const SKIP_DB = !process.env.DATABASE_URL || productionSchema;
const RUN_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const USER_PREFIX = `u-tandai-${RUN_ID}`;
const USER_LIKE = `u-tandai-${RUN_ID}%`;
const K4_PREFIX = `uji-tandai-k4-${RUN_ID}`;
const K6_PREFIX = `uji-tandai-k6-${RUN_ID}`;
const K4_TOPIC = 'uji-tandai-topik';
const K6_BAB = 'uji-tandai-bab';

let muridA, muridB, muridC, orangTua, orangTuaKosong, guru, admin;
let k4Available, k4Available2, k4NotAvailable, k4Rejected, k6Lolos, k6Draf;

async function seedUser(username, peran) {
  const password = 'Pass-Uji-1';
  const passwordHash = await hashPasswordBaru(password);
  await query(
    `INSERT INTO akun (username, peran, password_hash, salt)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (username) DO UPDATE
     SET peran = EXCLUDED.peran,
         password_hash = EXCLUDED.password_hash,
         salt = EXCLUDED.salt`,
    [username, peran, passwordHash, '']
  );
  const login = await authLogin({ username, password });
  assert.equal(login.ok, true, `login gagal untuk ${username}: ${JSON.stringify(login)}`);
  const token = login.token || login.ctx?.token || login.data?.token || login.session?.token;
  assert.ok(token, `login tidak mengembalikan token untuk ${username}: ${JSON.stringify(login)}`);
  return { username, peran, token };
}

function userCall(user, action, payload = {}) {
  return tandaiHandlers[action]({ token: user.token, ...payload });
}

async function tambah(user, questionId) {
  return userCall(user, 'tandai.tambah', { questionId });
}

async function hapus(user, questionId) {
  return userCall(user, 'tandai.hapus', { questionId });
}

async function list(user, payload = {}) {
  return userCall(user, 'tandai.list', payload);
}

async function countTandai(user, questionId) {
  const result = await query(
    'SELECT COUNT(*)::int AS jumlah FROM tandai_sulit WHERE murid = $1 AND question_id = $2',
    [user.username, questionId]
  );
  return Number(result.rows[0]?.jumlah ?? 0);
}

async function getTandaiTopic(user, questionId) {
  const result = await query(
    'SELECT topic_id FROM tandai_sulit WHERE murid = $1 AND question_id = $2',
    [user.username, questionId]
  );
  return result.rows[0]?.topic_id ?? null;
}

before(async () => {
  if (SKIP_DB) return;

  muridA = await seedUser(`${USER_PREFIX}-a`, 'murid');
  muridB = await seedUser(`${USER_PREFIX}-b`, 'murid');
  muridC = await seedUser(`${USER_PREFIX}-c`, 'murid');
  orangTua = await seedUser(`${USER_PREFIX}-ortu`, 'orang_tua');
  orangTuaKosong = await seedUser(`${USER_PREFIX}-ortu-kosong`, 'orang_tua');
  guru = await seedUser(`${USER_PREFIX}-guru`, 'guru');
  admin = await seedUser(`${USER_PREFIX}-admin`, 'pemilik_admin');

  await query(
    'INSERT INTO wali_murid (pemegang, murid) VALUES ($1, $2), ($1, $3)',
    [orangTua.username, muridA.username, muridB.username]
  );

  k4Available = `${K4_PREFIX}-available`;
  k4Available2 = `${K4_PREFIX}-available2`;
  k4NotAvailable = `${K4_PREFIX}-notavailable`;
  k4Rejected = `${K4_PREFIX}-rejected`;
  k6Lolos = `${K6_PREFIX}-lolos`;
  k6Draf = `${K6_PREFIX}-draf`;

  const insertK4 = async (id, learnerAvailability, reviewStatus) => {
    await query(
      `INSERT INTO bank_soal (id, subject_id, topic_id, type, stem, choices, learner_availability, review_status)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
      [id, 'pjok', K4_TOPIC, 'pilgan', 'Soal uji tandai K4', '[]', learnerAvailability, reviewStatus]
    );
  };

  await insertK4(k4Available, 'available', 'approved');
  await insertK4(k4Available2, 'available', 'approved');
  await insertK4(k4NotAvailable, 'unavailable', 'approved');
  await insertK4(k4Rejected, 'available', 'rejected');

  const insertK6 = async (id, status) => {
    await query(
      `INSERT INTO bank_soal_kelas6 (id, mapel, mode, status, bab, subbab, sumber, tipe_soal, stimulus_id, pertanyaan)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, 'bi', 'latihan', status, K6_BAB, 'sub', 'sumber', 'pilgan', '', 'Soal uji tandai K6']
    );
  };

  await insertK6(k6Lolos, 'lolos');
  await insertK6(k6Draf, 'draf');
});

beforeEach(async () => {
  if (SKIP_DB) return;
  await query(
    'DELETE FROM tandai_sulit WHERE murid LIKE $1 OR question_id LIKE $2 OR question_id LIKE $3',
    [USER_LIKE, `${K4_PREFIX}%`, `${K6_PREFIX}%`]
  );
});

after(async () => {
  if (SKIP_DB) return;

  await query(
    'DELETE FROM tandai_sulit WHERE murid LIKE $1 OR question_id LIKE $2 OR question_id LIKE $3',
    [USER_LIKE, `${K4_PREFIX}%`, `${K6_PREFIX}%`]
  );
  await query('DELETE FROM sesi WHERE username LIKE $1', [USER_LIKE]);
  await query('DELETE FROM wali_murid WHERE pemegang LIKE $1 OR murid LIKE $1', [USER_LIKE]);
  await query('DELETE FROM akun WHERE username LIKE $1', [USER_LIKE]);
  await query('DELETE FROM bank_soal WHERE id LIKE $1', [`${K4_PREFIX}%`]);
  await query('DELETE FROM bank_soal_kelas6 WHERE id LIKE $1', [`${K6_PREFIX}%`]);
});

test('guard skema produksi', { skip: !productionSchema || !process.env.DATABASE_URL }, () => {
  assert.ok(productionSchema);
});

test('tambah: murid menandai soal K4 available -> ok, baris ada dengan topic_id dari bank', { skip: SKIP_DB }, async () => {
  const res = await tambah(muridA, k4Available);
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(res, { ok: true, ditandai: true, sudahAda: false });
  assert.equal(await countTandai(muridA, k4Available), 1);
  assert.equal(await getTandaiTopic(muridA, k4Available), K4_TOPIC);
});

test('tambah ganda: soal sama murid sama -> ok sudahAda:true dan hanya satu baris', { skip: SKIP_DB }, async () => {
  await tambah(muridA, k4Available);
  const res = await tambah(muridA, k4Available);
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(res, { ok: true, ditandai: true, sudahAda: true });
  assert.equal(await countTandai(muridA, k4Available), 1);
});

test('tambah: soal K6 mode latihan status lolos -> ok, topic_id = bab', { skip: SKIP_DB }, async () => {
  const res = await tambah(muridA, k6Lolos);
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(res, { ok: true, ditandai: true, sudahAda: false });
  assert.equal(await getTandaiTopic(muridA, k6Lolos), K6_BAB);
});

test('tambah: soal K6 status draf -> FORBIDDEN', { skip: SKIP_DB }, async () => {
  const res = await tambah(muridA, k6Draf);
  assert.equal(res.ok, false, JSON.stringify(res));
  assert.deepEqual(res.error, { code: 'FORBIDDEN', message: 'Soal ini tidak tersedia untuk latihan.' });
});

test('tambah: soal tidak ada di kedua bank -> NOT_FOUND', { skip: SKIP_DB }, async () => {
  const missingId = `${K6_PREFIX}-missing`;
  const res = await tambah(muridA, missingId);
  assert.equal(res.ok, false, JSON.stringify(res));
  assert.deepEqual(res.error, { code: 'NOT_FOUND', message: 'Soal tidak ditemukan.' });
});

test('tambah: soal K4 learner_availability bukan available -> FORBIDDEN', { skip: SKIP_DB }, async () => {
  const res = await tambah(muridA, k4NotAvailable);
  assert.equal(res.ok, false, JSON.stringify(res));
  assert.deepEqual(res.error, { code: 'FORBIDDEN', message: 'Soal ini tidak tersedia untuk latihan.' });
});

test('tambah: soal K4 review_status rejected -> FORBIDDEN', { skip: SKIP_DB }, async () => {
  const res = await tambah(muridA, k4Rejected);
  assert.equal(res.ok, false, JSON.stringify(res));
  assert.deepEqual(res.error, { code: 'FORBIDDEN', message: 'Soal ini tidak tersedia untuk latihan.' });
});

test('tambah: tanpa questionId -> VALIDATION', { skip: SKIP_DB }, async () => {
  const res = await tandaiHandlers['tandai.tambah']({ token: muridA.token });
  assert.equal(res.ok, false, JSON.stringify(res));
  assert.deepEqual(res.error, { code: 'VALIDATION', message: 'questionId wajib diisi.' });
});

test('tambah: oleh orang_tua -> FORBIDDEN', { skip: SKIP_DB }, async () => {
  const res = await tambah(orangTua, k4Available);
  assert.equal(res.ok, false, JSON.stringify(res));
  assert.deepEqual(res.error, { code: 'FORBIDDEN', message: 'Peran Anda tidak boleh melakukan ini.' });
});

test('hapus: tambah lalu hapus -> ok dihapus:true dan baris hilang', { skip: SKIP_DB }, async () => {
  await tambah(muridB, k4Available);
  const res = await hapus(muridB, k4Available);
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(res, { ok: true, dihapus: true, questionId: k4Available });
  assert.equal(await countTandai(muridB, k4Available), 0);
});

test('hapus: tanda tidak ada -> NOT_FOUND', { skip: SKIP_DB }, async () => {
  const res = await hapus(muridC, k4Available);
  assert.equal(res.ok, false, JSON.stringify(res));
  assert.deepEqual(res.error, { code: 'NOT_FOUND', message: 'Tanda tidak ditemukan.' });
});

test('hapus oleh murid lain: tanda A tidak ikut terhapus', { skip: SKIP_DB }, async () => {
  await tambah(muridA, k4Available);
  const res = await hapus(muridC, k4Available);
  assert.equal(res.ok, false, JSON.stringify(res));
  assert.deepEqual(res.error, { code: 'NOT_FOUND', message: 'Tanda tidak ditemukan.' });
  assert.equal(await countTandai(muridA, k4Available), 1);
});

test('hapus: tanpa questionId -> VALIDATION', { skip: SKIP_DB }, async () => {
  const res = await tandaiHandlers['tandai.hapus']({ token: muridA.token });
  assert.equal(res.ok, false, JSON.stringify(res));
  assert.deepEqual(res.error, { code: 'VALIDATION', message: 'questionId wajib diisi.' });
});

test('list: oleh murid -> FORBIDDEN', { skip: SKIP_DB }, async () => {
  const res = await list(muridA);
  assert.equal(res.ok, false, JSON.stringify(res));
  assert.deepEqual(res.error, { code: 'FORBIDDEN', message: 'Peran Anda tidak boleh melakukan ini.' });
});

test('list oleh orang_tua terpetakan: 2 murid menandai soal yang sama -> satu grup dengan jumlah 2', { skip: SKIP_DB }, async () => {
  await tambah(muridA, k4Available);
  await tambah(muridB, k4Available);

  const res = await list(orangTua, { topicId: K4_TOPIC });
  assert.equal(res.ok, true, JSON.stringify(res));
  const group = res.tandai.find((g) => g.questionId === k4Available);
  assert.ok(group, `group ${k4Available} tidak ditemukan`);
  assert.equal(group.topicId, K4_TOPIC);
  assert.equal(group.jumlah, 2);
  assert.deepEqual(new Set(group.murid), new Set([muridA.username, muridB.username]));
});

test('list oleh orang_tua terpetakan: filter murid ke anak terpetakan -> hanya grup anak itu', { skip: SKIP_DB }, async () => {
  await tambah(muridA, k4Available);
  await tambah(muridB, k4Available);

  const res = await list(orangTua, { topicId: K4_TOPIC, murid: muridA.username });
  assert.equal(res.ok, true, JSON.stringify(res));
  const group = res.tandai.find((g) => g.questionId === k4Available);
  assert.ok(group);
  assert.equal(group.jumlah, 1);
  assert.deepEqual(group.murid, [muridA.username]);
});

test('list oleh orang_tua: filter murid tidak terpetakan -> FORBIDDEN', { skip: SKIP_DB }, async () => {
  const res = await list(orangTua, { murid: muridC.username });
  assert.equal(res.ok, false, JSON.stringify(res));
  assert.deepEqual(res.error, { code: 'FORBIDDEN', message: 'Murid ini bukan tanggungan Anda.' });
});

test('list oleh guru dan pemilik_admin: melihat semua murid dan urutan jumlah DESC lalu questionId ASC', { skip: SKIP_DB }, async () => {
  await tambah(muridA, k4Available);
  await tambah(muridB, k4Available);
  await tambah(muridA, k4Available2);

  const guruRes = await list(guru, { topicId: K4_TOPIC });
  assert.equal(guruRes.ok, true, JSON.stringify(guruRes));
  assert.deepEqual(guruRes.tandai.map((g) => g.questionId), [k4Available, k4Available2]);

  const adminRes = await list(admin, { topicId: K4_TOPIC });
  assert.equal(adminRes.ok, true, JSON.stringify(adminRes));
  assert.deepEqual(adminRes.tandai.map((g) => g.questionId), [k4Available, k4Available2]);
});

test('list oleh orang_tua tanpa murid terpetakan -> ok tandai: []', { skip: SKIP_DB }, async () => {
  await tambah(muridA, k4Available);

  const res = await list(orangTuaKosong);
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(res.tandai, []);
});

test('list filter questionId -> hanya grup soal itu', { skip: SKIP_DB }, async () => {
  await tambah(muridB, k4Available2);

  const res = await list(guru, { questionId: k4Available2 });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.tandai.length, 1);
  assert.equal(res.tandai[0].questionId, k4Available2);
});

test('saya: murid membaca arsip tandanya sendiri, murid lain tidak ikut', { skip: SKIP_DB }, async () => {
  await tambah(muridA, k4Available);
  await tambah(muridB, k4Available2);

  const res = await userCall(muridA, 'tandai.saya');
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(res.tandai.map((t) => t.questionId), [k4Available]);

  const resWali = await userCall(orangTua, 'tandai.saya');
  assert.equal(resWali.ok, false);
});
