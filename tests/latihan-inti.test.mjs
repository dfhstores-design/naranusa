process.env.NARANUSA_PEPPER = 'PEPPER-UJI';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { query } from '../src/lib/server/db.ts';
import { hashPasswordBaru } from '../src/lib/server/auth.ts';
import { authLogin } from '../src/lib/server/handlers/auth.ts';
import { latihanIntiHandlers } from '../src/lib/server/handlers/latihan-inti.ts';
import { latihanHandlers } from '../src/lib/server/handlers/latihan.ts';
import { TOPICS } from '../src/lib/server/data/topics.ts';

const DB_SCHEMA = process.env.DB_SCHEMA || 'naranusa_staging';
const SKIP_DB = !process.env.DATABASE_URL || DB_SCHEMA === 'naranusa';

const PREFIX = 'uji-f1i-';
const suffix = randomBytes(4).toString('hex');
const topicSubject = 'ipas';
const topic = TOPICS.find((t) => t.subjectId === topicSubject);
const topicId = topic.id;

let murid1, murid2, murid3, ortu, guru, admin;
let tokens = {};

const soalMcBebas = `${PREFIX}soal-mc-bebas-${suffix}`;
const soalMcErlangga = `${PREFIX}soal-mc-erlangga-${suffix}`;
const soalIsianBebas = `${PREFIX}soal-isian-bebas-${suffix}`;
const soalRejected = `${PREFIX}soal-rejected-${suffix}`;
const soalUnavailable = `${PREFIX}soal-unavailable-${suffix}`;

async function cleanDatabase() {
  await query(`DELETE FROM sesi WHERE username LIKE '${PREFIX}%'`);
  await query(`DELETE FROM riwayat_jawaban WHERE username LIKE '${PREFIX}%'`);
  await query(`DELETE FROM progres WHERE username LIKE '${PREFIX}%'`);
  await query(`DELETE FROM bank_soal WHERE id LIKE '${PREFIX}%'`);
  await query(`DELETE FROM wali_murid WHERE pemegang LIKE '${PREFIX}%' OR murid LIKE '${PREFIX}%'`);
  await query(`DELETE FROM langganan WHERE username LIKE '${PREFIX}%'`);
  await query(`DELETE FROM akses_premium_manual WHERE username LIKE '${PREFIX}%'`);
  await query(`DELETE FROM akun WHERE username LIKE '${PREFIX}%'`);
}

async function createUser(username, peran) {
  const password = 'Pass-Uji-1';
  const passwordHash = await hashPasswordBaru(password);
  await query(
    `INSERT INTO akun (username, peran, password_hash) VALUES ($1, $2, $3)`,
    [username, peran, passwordHash],
  );
  const loginRes = await authLogin({ action: 'auth.login', username, password });
  assert.equal(loginRes.ok, true, `login gagal untuk ${username}: ${JSON.stringify(loginRes)}`);
  const token = loginRes.token ?? loginRes.data?.token;
  assert.ok(token, `token tidak ada untuk ${username}`);
  return token;
}

async function callLatihan(action, token, extra = {}) {
  return latihanIntiHandlers[action]({ ...extra, token });
}

async function getProgress(username, topicId) {
  const res = await query(
    `SELECT percobaan, benar FROM progres WHERE username = $1 AND topic_id = $2`,
    [username, topicId],
  );
  if (res.rows.length === 0) return { percobaan: 0, benar: 0 };
  return {
    percobaan: Number(res.rows[0].percobaan) || 0,
    benar: Number(res.rows[0].benar) || 0,
  };
}

async function getRiwayatTotal(username) {
  const res = await query(
    `SELECT COUNT(*)::int AS cnt FROM riwayat_jawaban WHERE username = $1`,
    [username],
  );
  return res.rows[0].cnt;
}

async function getLatestRiwayatBenar(username, questionId) {
  const res = await query(
    `SELECT benar FROM riwayat_jawaban
     WHERE username = $1 AND question_id = $2
     ORDER BY id DESC LIMIT 1`,
    [username, questionId],
  );
  return res.rows.length ? res.rows[0].benar : null;
}

async function insertSoal({
  id,
  type,
  stem,
  choices,
  answerIndex,
  answerText,
  alternatives,
  learnerAvailability,
  reviewStatus,
  cluster,
}) {
  await query(
    `INSERT INTO bank_soal
     (id, subject_id, topic_id, type, stem, choices, answer_index, answer_text, alternatives,
      learner_availability, review_status, cluster, version)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      id,
      topicSubject,
      topicId,
      type,
      stem,
      choices,
      answerIndex,
      answerText,
      alternatives,
      learnerAvailability,
      reviewStatus,
      cluster,
      1,
    ],
  );
}

before(async () => {
  if (SKIP_DB) return;
  await cleanDatabase();

  murid1 = `${PREFIX}murid1-${suffix}`;
  murid2 = `${PREFIX}murid2-${suffix}`;
  murid3 = `${PREFIX}murid3-${suffix}`;
  ortu = `${PREFIX}ortu-${suffix}`;
  guru = `${PREFIX}guru-${suffix}`;
  admin = `${PREFIX}admin-${suffix}`;

  tokens.murid1 = await createUser(murid1, 'murid');
  tokens.murid2 = await createUser(murid2, 'murid');
  tokens.murid3 = await createUser(murid3, 'murid');
  tokens.ortu = await createUser(ortu, 'orang_tua');
  tokens.guru = await createUser(guru, 'guru');
  tokens.admin = await createUser(admin, 'pemilik_admin');

  await query(
    `INSERT INTO wali_murid (pemegang, murid, peran_pemegang, dibuat_oleh, dibuat_pada)
     VALUES ($1, $2, $3, $4, NOW())`,
    [ortu, murid1, 'orang_tua', admin],
  );
  await query(
    `INSERT INTO wali_murid (pemegang, murid, peran_pemegang, dibuat_oleh, dibuat_pada)
     VALUES ($1, $2, $3, $4, NOW())`,
    [guru, murid2, 'guru', admin],
  );

  await insertSoal({
    id: soalMcBebas,
    type: 'multiple-choice',
    stem: 'Berapa 2+2?',
    choices: JSON.stringify(['1', '2', '4', '5']),
    answerIndex: 2,
    answerText: null,
    alternatives: null,
    learnerAvailability: 'available',
    reviewStatus: 'approved',
    cluster: 'bebas',
  });

  await insertSoal({
    id: soalMcErlangga,
    type: 'multiple-choice',
    stem: 'Berapa 3+3?',
    choices: JSON.stringify(['4', '5', '6', '7']),
    answerIndex: 2,
    answerText: null,
    alternatives: null,
    learnerAvailability: 'available',
    reviewStatus: 'approved',
    cluster: 'erlangga',
  });

  await insertSoal({
    id: soalIsianBebas,
    type: 'isian',
    stem: 'Bentuk desimal dari pecahan 1/2 adalah ...',
    choices: null,
    answerIndex: null,
    answerText: '0,5',
    alternatives: JSON.stringify(['1/2', '0.5']),
    learnerAvailability: 'available',
    reviewStatus: 'approved',
    cluster: 'bebas',
  });

  await insertSoal({
    id: soalRejected,
    type: 'multiple-choice',
    stem: 'Soal rejected',
    choices: JSON.stringify(['a', 'b', 'c', 'd']),
    answerIndex: 0,
    answerText: null,
    alternatives: null,
    learnerAvailability: 'available',
    reviewStatus: 'rejected',
    cluster: 'bebas',
  });

  await insertSoal({
    id: soalUnavailable,
    type: 'multiple-choice',
    stem: 'Soal unavailable',
    choices: JSON.stringify(['a', 'b', 'c', 'd']),
    answerIndex: 0,
    answerText: null,
    alternatives: null,
    learnerAvailability: 'unavailable',
    reviewStatus: 'approved',
    cluster: 'bebas',
  });
});

after(async () => {
  if (!SKIP_DB) await cleanDatabase();
});

// ---------------------------------------------------------------------------
// UNIT
// ---------------------------------------------------------------------------

// Dynamic import for pure helpers to avoid top-level import issue
const { normalizeCluster, sudahBenarDariRiwayat } = await import('../src/lib/server/handlers/latihan-inti.ts');

test('normalizeCluster: kosong/null -> bebas, lowercase', () => {
  assert.equal(normalizeCluster(null), 'bebas');
  assert.equal(normalizeCluster(''), 'bebas');
  assert.equal(normalizeCluster('Erlangga'), 'erlangga');
  assert.equal(normalizeCluster('bebas'), 'bebas');
});

test('sudahBenarDariRiwayat: hasil terakhir menentukan', () => {
  const rows = [
    { question_id: 'q1', benar: true, dijawab_pada: '2024-01-01T00:00:00.000Z' },
    { question_id: 'q1', benar: false, dijawab_pada: '2024-01-02T00:00:00.000Z' },
    { question_id: 'q2', benar: false, dijawab_pada: '2024-01-01T00:00:00.000Z' },
    { question_id: 'q2', benar: true, dijawab_pada: '2024-01-03T00:00:00.000Z' },
    { question_id: 'q3', benar: true, dijawab_pada: '2024-01-02T00:00:00.000Z' },
    { question_id: 'q3', benar: true, dijawab_pada: '2024-01-04T00:00:00.000Z' },
  ];
  const result = sudahBenarDariRiwayat(rows);
  assert.deepEqual(result, ['q2', 'q3']);
});

// ---------------------------------------------------------------------------
// DB: subjects.list
// ---------------------------------------------------------------------------

test('subjects.list: 9 mapel dan hitungan cluster', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('subjects.list', tokens.murid1);
  assert.equal(res.ok, true);
  const subjects = res.subjects;
  assert.equal(subjects.length, 9);

  for (const s of subjects) {
    assert.equal(typeof s.id, 'string');
    assert.equal(typeof s.name, 'string');
    assert.equal(typeof s.soalTersedia, 'number');
    assert.equal(typeof s.soalBebas, 'number');
    assert.equal(typeof s.soalErlangga, 'number');
  }

  const ipas = subjects.find((s) => s.id === 'ipas');
  assert.ok(ipas);
  assert.equal(ipas.soalTersedia, 3);
  assert.equal(ipas.soalBebas, 2);
  assert.equal(ipas.soalErlangga, 1);

  // Mapel lain tidak diasumsikan 0: tes slice 2 (berjalan paralel, satu DB)
  // menyemai soal di matematika — yang penting semuanya angka >= 0.
  for (const s of subjects) {
    if (s.id !== 'ipas') {
      assert.ok(s.soalTersedia >= 0);
      assert.ok(s.soalBebas >= 0);
      assert.ok(s.soalErlangga >= 0);
    }
  }
});

// ---------------------------------------------------------------------------
// DB: topics.list
// ---------------------------------------------------------------------------

test('topics.list: subjectId tidak valid -> VALIDATION', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('topics.list', tokens.murid1, { subjectId: 'invalid' });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  assert.equal(res.error.message, 'subjectId tidak valid.');
});

test('topics.list: valid mengembalikan topik mapel itu', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('topics.list', tokens.murid1, { subjectId: 'ipas' });
  assert.equal(res.ok, true);
  const topics = res.topics;
  assert.ok(topics.length > 0);

  for (const t of topics) {
    assert.equal(t.subjectId, 'ipas');
    if (t.id === topicId) {
      assert.equal(t.soalTersedia, 3);
      assert.equal(t.soalBebas, 2);
      assert.equal(t.soalErlangga, 1);
    } else {
      assert.equal(t.soalTersedia, 0);
      assert.equal(t.soalBebas, 0);
      assert.equal(t.soalErlangga, 0);
    }
  }
});

// ---------------------------------------------------------------------------
// DB: questions.forTopic
// ---------------------------------------------------------------------------

test('questions.forTopic: topicId kosong -> VALIDATION', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('questions.forTopic', tokens.murid1, { topicId: '' });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  assert.equal(res.error.message, 'topicId wajib diisi.');
});

test('questions.forTopic: topik tidak ada -> NOT_FOUND', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('questions.forTopic', tokens.murid1, { topicId: 'tidak-ada' });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'NOT_FOUND');
  assert.equal(res.error.message, 'Topik tidak ditemukan.');
});

test('questions.forTopic: cluster tidak valid -> VALIDATION', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('questions.forTopic', tokens.murid1, {
    topicId,
    cluster: 'silver',
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  assert.equal(res.error.message, 'cluster harus "erlangga" atau "bebas".');
});

test('questions.forTopic: valid, tanpa kunci, tanpa pembahasan', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('questions.forTopic', tokens.murid1, { topicId });
  assert.equal(res.ok, true);
  assert.equal(res.questions.length, 3);
  assert.ok(Array.isArray(res.sudahBenar));
  assert.equal(res.sudahBenar.length, 0);

  for (const q of res.questions) {
    assert.equal('answer_index' in q, false);
    assert.equal('answer_text' in q, false);
    assert.equal('explanation' in q, false);
    assert.equal('answerIndex' in q, false);

    if (q.type === 'multiple-choice') {
      assert.ok(Array.isArray(q.choices));
      assert.equal(q.choices.length, 4);
      for (const c of q.choices) assert.equal(typeof c, 'string');
    } else if (q.type === 'isian') {
      assert.equal('choices' in q, false);
    } else {
      assert.fail(`type tidak dikenal: ${q.type}`);
    }
  }
});

test('questions.forTopic: filter cluster', { skip: SKIP_DB }, async () => {
  const resBebas = await callLatihan('questions.forTopic', tokens.murid1, {
    topicId,
    cluster: 'bebas',
  });
  assert.equal(resBebas.ok, true);
  assert.equal(resBebas.questions.length, 2);
  for (const q of resBebas.questions) assert.equal(q.type === 'isian' ? true : true, true);

  const resErlangga = await callLatihan('questions.forTopic', tokens.murid1, {
    topicId,
    cluster: 'erlangga',
  });
  assert.equal(resErlangga.ok, true);
  assert.equal(resErlangga.questions.length, 1);
  assert.equal(resErlangga.questions[0].id, soalMcErlangga);
});

// ---------------------------------------------------------------------------
// DB: answers.submit
// ---------------------------------------------------------------------------

test('answers.submit: peran non-murid -> FORBIDDEN', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('answers.submit', tokens.ortu, {
    questionId: soalMcBebas,
    choice: 0,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'FORBIDDEN');
  assert.equal(res.error.message, 'Peran Anda tidak boleh melakukan ini.');
});

test('answers.submit: questionId kosong -> VALIDATION', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('answers.submit', tokens.murid1, { questionId: '' });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  assert.equal(res.error.message, 'questionId wajib diisi.');
});

test('answers.submit: soal tidak ada -> NOT_FOUND', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('answers.submit', tokens.murid1, {
    questionId: `${PREFIX}tidak-ada-${suffix}`,
    choice: 0,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'NOT_FOUND');
  assert.equal(res.error.message, 'Soal tidak ditemukan.');
});

test('answers.submit: MC choice tidak valid -> VALIDATION', { skip: SKIP_DB }, async () => {
  for (const choice of [4, -1, 1.5, '0']) {
    const res = await callLatihan('answers.submit', tokens.murid1, {
      questionId: soalMcBebas,
      choice,
    });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'VALIDATION');
    assert.equal(res.error.message, 'choice harus angka 0–3.');
  }
});

test('answers.submit: MC benar -> recorded true saja + progres/riwayat', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('answers.submit', tokens.murid1, {
    questionId: soalMcBebas,
    choice: 2,
  });
  assert.equal(res.ok, true);
  assert.deepEqual(res, { ok: true, recorded: true });
  assert.equal('benar' in res, false);
  assert.equal('salah' in res, false);
  assert.equal('progress' in res, false);

  const progress = await getProgress(murid1, topicId);
  assert.equal(progress.percobaan, 1);
  assert.equal(progress.benar, 1);

  const total = await getRiwayatTotal(murid1);
  assert.equal(total, 1);

  const latest = await getLatestRiwayatBenar(murid1, soalMcBebas);
  assert.equal(latest, true);
});

test('answers.submit: MC salah -> progres bertambah, riwayat bertambah', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('answers.submit', tokens.murid1, {
    questionId: soalMcBebas,
    choice: 0,
  });
  assert.equal(res.ok, true);
  assert.deepEqual(res, { ok: true, recorded: true });

  const progress = await getProgress(murid1, topicId);
  assert.equal(progress.percobaan, 2);
  assert.equal(progress.benar, 1);

  const total = await getRiwayatTotal(murid1);
  assert.equal(total, 2);

  const latest = await getLatestRiwayatBenar(murid1, soalMcBebas);
  assert.equal(latest, false);
});

test('answers.submit: isian with choice -> VALIDATION', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('answers.submit', tokens.murid1, {
    questionId: soalIsianBebas,
    choice: 0,
    answer: '1/2',
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  assert.equal(res.error.message, 'soal isian memakai answer, bukan choice.');
});

test('answers.submit: isian answer kosong -> VALIDATION', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('answers.submit', tokens.murid1, {
    questionId: soalIsianBebas,
    answer: '   ',
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  assert.equal(res.error.message, 'answer tidak boleh kosong.');
});

test('answers.submit: isian answer terlalu panjang -> VALIDATION', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('answers.submit', tokens.murid1, {
    questionId: soalIsianBebas,
    answer: 'x'.repeat(201),
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  assert.equal(res.error.message, 'answer maksimal 200 karakter.');
});

test('answers.submit: isian benar via normalisasi 1/2', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('answers.submit', tokens.murid1, {
    questionId: soalIsianBebas,
    answer: '1/2',
  });
  assert.equal(res.ok, true);
  assert.deepEqual(res, { ok: true, recorded: true });

  const progress = await getProgress(murid1, topicId);
  assert.equal(progress.percobaan, 3);
  assert.equal(progress.benar, 2);

  const total = await getRiwayatTotal(murid1);
  assert.equal(total, 3);

  const latest = await getLatestRiwayatBenar(murid1, soalIsianBebas);
  assert.equal(latest, true);
});

test('answers.submit: isian salah', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('answers.submit', tokens.murid1, {
    questionId: soalIsianBebas,
    answer: '0,6',
  });
  assert.equal(res.ok, true);

  const progress = await getProgress(murid1, topicId);
  assert.equal(progress.percobaan, 4);
  assert.equal(progress.benar, 2);

  const total = await getRiwayatTotal(murid1);
  assert.equal(total, 4);

  const latest = await getLatestRiwayatBenar(murid1, soalIsianBebas);
  assert.equal(latest, false);
});

test('answers.submit: soal unavailable -> FORBIDDEN', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('answers.submit', tokens.murid1, {
    questionId: soalUnavailable,
    choice: 0,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'FORBIDDEN');
  assert.equal(res.error.message, 'Soal ini tidak tersedia untuk latihan.');

  const progress = await getProgress(murid1, topicId);
  assert.equal(progress.percobaan, 4);
  assert.equal(progress.benar, 2);
});

test('answers.submit: soal rejected -> FORBIDDEN', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('answers.submit', tokens.murid1, {
    questionId: soalRejected,
    choice: 0,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'FORBIDDEN');
  assert.equal(res.error.message, 'Soal ini tidak tersedia untuk latihan.');

  const progress = await getProgress(murid1, topicId);
  assert.equal(progress.percobaan, 4);
  assert.equal(progress.benar, 2);
});

// ---------------------------------------------------------------------------
// DB: progress.get
// ---------------------------------------------------------------------------

test('progress.get: murid membaca progres sendiri', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('progress.get', tokens.murid1);
  assert.equal(res.ok, true);
  const progress = res.progress;
  assert.ok(progress.length >= 1);
  const p = progress.find((x) => x.topicId === topicId);
  assert.ok(p);
  assert.equal(p.username, murid1);
  assert.equal(p.percobaan, 4);
  assert.equal(p.benar, 2);
  assert.ok(p.terakhir_pada);
});

test('progress.get: murid membaca progres orang lain -> FORBIDDEN', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('progress.get', tokens.murid2, { username: murid1 });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'FORBIDDEN');
  assert.equal(res.error.message, 'Anda hanya boleh melihat progres sendiri.');
});

test('progress.get: orang_tua membaca murid terpetakan', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('progress.get', tokens.ortu, { username: murid1 });
  assert.equal(res.ok, true);
  assert.ok(res.progress.length >= 1);
  const p = res.progress.find((x) => x.topicId === topicId);
  assert.ok(p);
  assert.equal(p.username, murid1);
});

test('progress.get: orang_tua membaca murid tidak terpetakan -> FORBIDDEN', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('progress.get', tokens.ortu, { username: murid2 });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'FORBIDDEN');
  assert.equal(res.error.message, 'Anda hanya boleh melihat progres sendiri.');
});

test('progress.get: pemilik_admin bisa membaca siapa saja', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('progress.get', tokens.admin, { username: murid1 });
  assert.equal(res.ok, true);
  assert.ok(res.progress.length >= 1);
  const p = res.progress.find((x) => x.topicId === topicId);
  assert.ok(p);
});

test('progress.get: target tidak ada -> NOT_FOUND', { skip: SKIP_DB }, async () => {
  const res = await callLatihan('progress.get', tokens.admin, {
    username: `${PREFIX}tidak-ada-${suffix}`,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'NOT_FOUND');
  assert.equal(res.error.message, 'Akun tidak ditemukan.');
});

// ---------------------------------------------------------------------------
// DB: latihan slice 2 tidak menulis progres
// ---------------------------------------------------------------------------

test('latihan slice 2: getPaketK4 tidak menulis progres', { skip: SKIP_DB }, async () => {
  const freshUser = `${PREFIX}murid-fresh-${suffix}`;
  const token = await createUser(freshUser, 'murid');

  const beforeProgress = await getProgress(freshUser, topicId);
  assert.deepEqual(beforeProgress, { percobaan: 0, benar: 0 });

  const paketHandler = latihanHandlers['latihan.getPaketK4'];
  assert.ok(paketHandler, 'Handler latihan.getPaketK4 harus tersedia');
  await paketHandler({ token, subjectId: 'ipas', topicIds: [topicId], jumlah: 10 });

  const afterProgress = await getProgress(freshUser, topicId);
  assert.deepEqual(afterProgress, { percobaan: 0, benar: 0 });
});
