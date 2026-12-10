import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NARANUSA_PEPPER = 'PEPPER-UJI';
if (!process.env.DB_SCHEMA) process.env.DB_SCHEMA = 'naranusa_staging';

const productionSchema = process.env.DB_SCHEMA === 'naranusa';
const SKIP_DB = !process.env.DATABASE_URL || productionSchema;
const suite = SKIP_DB ? test.skip : test;

const { query, hashPasswordBaru } = await import('../src/lib/server/auth.ts');
const { authLogin } = await import('../src/lib/server/handlers/auth.ts');
const { adminSoalHandlers, BANK_MAPEL_UNSUPPORTED_MSG } = await import('../src/lib/server/handlers/admin-soal.ts');

const RUN_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const USER_PREFIX = `u-admin-soal-${RUN_ID}`;
const Q_PREFIX = `uji-admin-soal-${RUN_ID}`;
const PULL_PREFIX = `bank-pull-${RUN_ID}`;
const SOURCE_EXTRA = `sumber-admin-soal-${RUN_ID}`;
const PASSWORD = 'Pass-Uji-1';
const USERS = [
  `${USER_PREFIX}-admin`,
  `${USER_PREFIX}-guru`,
  `${USER_PREFIX}-ortu`,
  `${USER_PREFIX}-murid`
];

suite('admin-soal slice 6A', async (t) => {
  let adminToken;
  let guruToken;
  let orangTuaToken;
  let muridToken;

  async function seedUser(username, peran) {
    const hash = await hashPasswordBaru(PASSWORD);
    await query('INSERT INTO akun (username, password_hash, peran) VALUES ($1,$2,$3)', [username, hash, peran]);
    const login = await authLogin({ username, password: PASSWORD });
    assert.equal(login.ok, true);
    return login.token;
  }

  async function clearBankRows() {
    await query(
      'DELETE FROM bank_soal WHERE id LIKE $1 OR id LIKE $2 OR id LIKE $3',
      [`${Q_PREFIX}%`, `${PULL_PREFIX}%`, `erl-mtk-bilangan-%`]
    );
  }

  async function createSoal(token, id, overrides = {}) {
    const question = {
      id,
      subjectId: 'matematika',
      topicId: 'mtk-bilangan',
      type: 'multiple-choice',
      stem: 'Berapakah hasil 1 + 1?',
      choices: ['1', '2', '3', '4'],
      answerIndex: 1,
      explanation: 'Satu tambah satu sama dengan dua.',
      sourceIds: ['erlangga-mtk-2023'],
      sourceLocator: 'Buku MTK halaman 10',
      cp_ref: 'CP MTK',
      atp_goal_id: 'ATP MTK',
      difficulty: 'belum dinilai',
      reviewStatus: 'needs_teacher_review',
      learnerAvailability: 'available',
      cluster: 'bebas',
      ...overrides
    };
    return adminSoalHandlers['admin.questions.create']({ token, question });
  }

  try {
    await query('INSERT INTO indeks_sumber (id, judul) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING', [
      'erlangga-mtk-2023',
      'Erlangga MTK 2023'
    ]);
    await query(
      'INSERT INTO indeks_sumber (id, judul, penerbit, tahun) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING',
      [SOURCE_EXTRA, 'Sumber Uji Admin Soal', 'Penerbit Uji', 2024]
    );

    adminToken = await seedUser(`${USER_PREFIX}-admin`, 'pemilik_admin');
    guruToken = await seedUser(`${USER_PREFIX}-guru`, 'guru');
    orangTuaToken = await seedUser(`${USER_PREFIX}-ortu`, 'orang_tua');
    muridToken = await seedUser(`${USER_PREFIX}-murid`, 'murid');

    await t.test('matriks peran menolak peran yang tidak diizinkan', async () => {
      const tokens = {
        admin: adminToken,
        guru: guruToken,
        orang_tua: orangTuaToken,
        murid: muridToken
      };
      const allowed = {
        'admin.questions.list': ['admin', 'guru', 'orang_tua'],
        'admin.questions.create': ['admin', 'guru', 'orang_tua'],
        'admin.questions.update': ['admin', 'guru'],
        'admin.import': ['admin', 'guru', 'orang_tua'],
        'admin.review': ['admin', 'guru'],
        'admin.pullBank': ['admin']
      };
      const bodies = {
        'admin.questions.list': (token) => ({ token }),
        'admin.questions.create': (token) => ({ token, question: {} }),
        'admin.questions.update': (token) => ({ token, question: { id: 'x' } }),
        'admin.import': (token) => ({ token, questions: [] }),
        'admin.review': (token) => ({ token, topicId: 'mtk-bilangan', status: 'StatusTidakValid' }),
        'admin.pullBank': (token) => ({ token, mapel: 'tidak-valid' })
      };

      for (const action of Object.keys(allowed)) {
        for (const role of Object.keys(tokens)) {
          const res = await adminSoalHandlers[action](bodies[action](tokens[role]));
          if (allowed[action].includes(role)) {
            assert.notEqual(res?.error?.code, 'FORBIDDEN', `${action} untuk ${role} seharusnya tidak FORBIDDEN`);
          } else {
            assert.equal(res?.error?.code, 'FORBIDDEN', `${action} untuk ${role} seharusnya FORBIDDEN`);
            assert.equal(res.error.message, 'Peran Anda tidak boleh melakukan ini.');
          }
        }
      }

      const invalid = await adminSoalHandlers['admin.questions.list']({ token: 'token-salah' });
      assert.equal(invalid.error.code, 'UNAUTHORIZED');
      assert.equal(invalid.error.message, 'Sesi tidak valid atau sudah berakhir. Masuk lagi.');
    });

    await t.test('questions.list filter dan visibilitas kunci', async () => {
      const pgId = `${Q_PREFIX}-list-pg`;
      const isianId = `${Q_PREFIX}-list-isian`;

      await createSoal(adminToken, pgId, {
        stem: 'PG list unik cukup panjang',
        reviewStatus: 'approved',
        cluster: 'bebas'
      });
      await createSoal(adminToken, isianId, {
        type: 'isian',
        stem: 'Isian list unik cukup panjang',
        choices: [],
        answerIndex: undefined,
        answerText: 'jawaban',
        alternatives: ['alt'],
        reviewStatus: 'needs_teacher_review',
        cluster: 'erlangga'
      });

      const allAdmin = await adminSoalHandlers['admin.questions.list']({ token: adminToken });
      assert.equal(allAdmin.ok, true);
      assert.equal(allAdmin.questions.some((q) => q.id === pgId && q.answerIndex === 1), true);
      assert.equal(allAdmin.questions.some((q) => q.id === isianId && q.answerText === 'jawaban'), true);

      const guru = await adminSoalHandlers['admin.questions.list']({ token: guruToken });
      assert.equal(guru.questions.some((q) => q.id === pgId && q.answerIndex === 1), true);
      assert.equal(guru.questions.some((q) => q.id === isianId && q.answerText === 'jawaban'), true);

      const ortu = await adminSoalHandlers['admin.questions.list']({ token: orangTuaToken });
      assert.equal(ortu.questions.some((q) => q.id === pgId && 'answerIndex' in q), false);
      assert.equal(ortu.questions.some((q) => q.id === isianId && ('answerText' in q || 'alternatives' in q)), false);

      const filtered = await adminSoalHandlers['admin.questions.list']({
        token: adminToken,
        subjectId: 'matematika',
        topicId: 'mtk-bilangan',
        reviewStatus: 'approved',
        cluster: 'bebas'
      });
      assert.equal(filtered.questions.some((q) => q.id === pgId), true);
      assert.equal(filtered.questions.some((q) => q.id === isianId), false);

      const clusterError = await adminSoalHandlers['admin.questions.list']({ token: adminToken, cluster: 'salah' });
      assert.equal(clusterError.error.code, 'VALIDATION');
      assert.equal(clusterError.error.message, 'cluster harus "erlangga" atau "bebas".');
    });

    await t.test('questions.create valid, duplikat, dan validasi gagal', async () => {
      const id = `${Q_PREFIX}-create-valid`;
      const created = await createSoal(adminToken, id);
      assert.equal(created.ok, true);
      assert.deepEqual(created, { ok: true, id, version: 1 });

      const dup = await createSoal(adminToken, id);
      assert.equal(dup.ok, false);
      assert.equal(dup.error.code, 'CONFLICT');
      assert.equal(dup.error.message, 'id sudah dipakai.');

      const audit = await query(`SELECT 1 FROM audit WHERE pelaku = $1 AND aksi = 'soal_dibuat'`, [
        `${USER_PREFIX}-admin`
      ]);
      assert.equal(audit.rows.length > 0, true);

      const badStem = await createSoal(adminToken, `${Q_PREFIX}-bad-stem`, { stem: 'abc' });
      assert.equal(badStem.error.code, 'VALIDATION');
      assert.equal(badStem.error.message, 'stem terlalu pendek.');

      const badChoices = await createSoal(adminToken, `${Q_PREFIX}-bad-choices`, { choices: ['a', 'b', 'c'] });
      assert.equal(badChoices.error.message, 'choices harus 4 opsi.');

      const badSource = await createSoal(adminToken, `${Q_PREFIX}-bad-source`, { sourceIds: ['sumber-unknown'] });
      assert.equal(badSource.error.message, 'sourceIds berisi id sumber yang tidak dikenal: sumber-unknown');

      const badTopic = await createSoal(adminToken, `${Q_PREFIX}-bad-topic`, { topicId: 'tik-berpikir-komputasional' });
      assert.equal(badTopic.error.code, 'VALIDATION');
      assert.equal(badTopic.error.message, 'topicId bukan bagian dari subjectId.');
    });

    await t.test('questions.update merge, versi naik, not found', async () => {
      const id = `${Q_PREFIX}-update-merge`;
      await createSoal(adminToken, id);

      const updated = await adminSoalHandlers['admin.questions.update']({
        token: guruToken,
        question: { id, stem: 'Stem baru update cukup panjang', cluster: 'erlangga' }
      });
      assert.equal(updated.ok, true);
      assert.equal(updated.version, 2);

      const row = await query('SELECT stem, cluster, version, topic_id FROM bank_soal WHERE id = $1', [id]);
      assert.equal(row.rows[0].stem, 'Stem baru update cukup panjang');
      assert.equal(row.rows[0].cluster, 'erlangga');
      assert.equal(row.rows[0].version, 2);
      assert.equal(row.rows[0].topic_id, 'mtk-bilangan');

      const forbidden = await adminSoalHandlers['admin.questions.update']({
        token: orangTuaToken,
        question: { id }
      });
      assert.equal(forbidden.error.code, 'FORBIDDEN');

      const missing = await adminSoalHandlers['admin.questions.update']({
        token: guruToken,
        question: { id: `${Q_PREFIX}-update-ghost` }
      });
      assert.equal(missing.error.code, 'NOT_FOUND');
      assert.equal(missing.error.message, 'Soal tidak ditemukan.');
    });

    await t.test('import campuran valid/gagal, batas jumlah', async () => {
      const existingId = `${Q_PREFIX}-import-existing`;
      await createSoal(adminToken, existingId);

      const okId = `${Q_PREFIX}-import-ok`;
      const dupId = `${Q_PREFIX}-import-dup`;
      const badId = `${Q_PREFIX}-import-bad-stem`;

      const question = (id, stem = 'Stem import unik cukup panjang') => ({
        id,
        subjectId: 'matematika',
        topicId: 'mtk-bilangan',
        type: 'multiple-choice',
        stem,
        choices: ['1', '2', '3', '4'],
        answerIndex: 0,
        explanation: 'Pembahasan import cukup panjang.',
        sourceIds: ['erlangga-mtk-2023'],
        sourceLocator: 'Buku MTK halaman 20',
        cp_ref: 'CP MTK',
        atp_goal_id: 'ATP MTK',
        difficulty: 'belum dinilai',
        reviewStatus: 'needs_teacher_review',
        learnerAvailability: 'available',
        cluster: 'bebas'
      });

      const res = await adminSoalHandlers['admin.import']({
        token: adminToken,
        questions: [
          question(okId),
          question(dupId, 'Stem dup pertama cukup panjang'),
          question(dupId, 'Stem dup kedua cukup panjang'),
          question(badId, 'abc'),
          question(existingId)
        ]
      });

      assert.equal(res.ok, true);
      assert.equal(res.accepted, 2);
      assert.equal(res.rejected, 3);
      assert.deepEqual(res.errors.map((e) => e.reason), [
        'id duplikat dalam berkas impor.',
        'stem terlalu pendek.',
        'id sudah dipakai.'
      ]);

      const empty = await adminSoalHandlers['admin.import']({ token: adminToken, questions: [] });
      assert.equal(empty.error.code, 'VALIDATION');
      assert.equal(empty.error.message, 'questions harus array berisi minimal 1 soal.');

      const many = Array.from({ length: 101 }, (_, i) => question(`${Q_PREFIX}-import-many-${i}`));
      const tooMany = await adminSoalHandlers['admin.import']({ token: adminToken, questions: many });
      assert.equal(tooMany.error.code, 'VALIDATION');
      assert.equal(tooMany.error.message, 'Maksimal 100 soal per impor.');
    });

    await t.test('pullBank invalid mapel dan parse/HTTP error', async () => {
      let fetchUrl = null;
      const noFetch = async () => {
        fetchUrl = 'seharusnya-tidak-terpanggil';
        return new Response(JSON.stringify({ questions: [] }), { status: 200 });
      };

      const invalidMapel = await adminSoalHandlers['admin.pullBank'](
        { token: adminToken, mapel: 'invalid' },
        { fetch: noFetch }
      );
      assert.equal(invalidMapel.error.code, 'VALIDATION');
      assert.equal(invalidMapel.error.message, BANK_MAPEL_UNSUPPORTED_MSG);
      assert.equal(fetchUrl, null);

      let requestedUrl = null;
      const errorFetch = async (url) => {
        requestedUrl = url;
        return new Response('', { status: 500 });
      };
      const httpError = await adminSoalHandlers['admin.pullBank']({ token: adminToken, mapel: 'mtk' }, { fetch: errorFetch });
      assert.equal(httpError.error.code, 'INVALID');
      assert.equal(httpError.error.message, 'Gagal mengambil bank soal dari repo (HTTP 500).');
      assert.equal(requestedUrl, 'https://raw.githubusercontent.com/dfhstores-design/bank-soal-sd/main/json/kelas-4/mtk.json');

      const nonArrayFetch = async () => new Response(JSON.stringify({ foo: 'bar' }), { status: 200 });
      const notArray = await adminSoalHandlers['admin.pullBank']({ token: adminToken, mapel: 'mtk' }, { fetch: nonArrayFetch });
      assert.equal(notArray.error.code, 'INVALID');
      assert.equal(notArray.error.message, 'Isi repo bukan array soal atau objek {questions: [...]}.');

      const badJsonFetch = async () => new Response('not-json', { status: 200 });
      const badJson = await adminSoalHandlers['admin.pullBank']({ token: adminToken, mapel: 'mtk' }, { fetch: badJsonFetch });
      assert.equal(badJson.error.code, 'INVALID');
      assert.equal(badJson.error.message, 'Isi repo bukan array soal atau objek {questions: [...]}.');
    });

    await t.test('pullBank sukses, dedupe id/stem, error baris', async () => {
      const existingId = `${Q_PREFIX}-pull-existing-id`;
      const stemDup = 'Stem dedupe pull bank unik cukup panjang';
      await createSoal(adminToken, existingId, { stem: stemDup });

      const okPgId = `${PULL_PREFIX}-ok-pg`;
      const okIsianId = `${PULL_PREFIX}-ok-isian`;
      const stemDupId = `${PULL_PREFIX}-stem-dup`;

      const repo = [
        {
          bab: 'Bab 1',
          id: okPgId,
          tipe: 'pg',
          pertanyaan: 'Pertanyaan PG pull bank cukup panjang',
          pilihan: ['a', 'b', 'c', 'd'],
          jawaban_benar: 'B',
          pembahasan: 'Pembahasan pull cukup',
          rujukan: 'Rujukan pull cukup',
          status: 'lolos'
        },
        {
          bab: 'Bab 1',
          id: okIsianId,
          tipe: 'isian',
          pertanyaan: 'Pertanyaan isian pull bank cukup panjang',
          jawaban_benar: 'jawab',
          jawaban_alternatif: ['jawab'],
          pembahasan: 'Pembahasan pull cukup',
          rujukan: 'Rujukan pull cukup',
          status: 'lolos'
        },
        {
          bab: 'Bab 1',
          id: stemDupId,
          tipe: 'pg',
          pertanyaan: stemDup,
          pilihan: ['a', 'b', 'c', 'd'],
          jawaban_benar: 'A',
          pembahasan: 'Pembahasan pull cukup',
          rujukan: 'Rujukan pull cukup'
        },
        {
          bab: 'Bab 1',
          id: existingId,
          tipe: 'pg',
          pertanyaan: 'Pertanyaan existing id cukup panjang',
          pilihan: ['a', 'b', 'c', 'd'],
          jawaban_benar: 'A',
          pembahasan: 'Pembahasan pull cukup',
          rujukan: 'Rujukan pull cukup'
        },
        {
          bab: 'Bab 99',
          id: null,
          tipe: 'pg',
          pertanyaan: 'Bab tidak dikenal cukup panjang',
          pilihan: ['a', 'b', 'c', 'd'],
          jawaban_benar: 'A',
          pembahasan: 'Pembahasan pull cukup',
          rujukan: 'Rujukan pull cukup'
        },
        {
          bab: 'Bab 1',
          id: `${PULL_PREFIX}-bad-tipe`,
          tipe: 'essai',
          pertanyaan: 'Tipe tidak dikenal cukup panjang',
          pilihan: ['a', 'b', 'c', 'd'],
          jawaban_benar: 'A',
          pembahasan: 'Pembahasan pull cukup',
          rujukan: 'Rujukan pull cukup'
        }
      ];

      let fetchUrl = null;
      const fetchMock = async (url) => {
        fetchUrl = url;
        return new Response(JSON.stringify({ questions: repo }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      };

      const res = await adminSoalHandlers['admin.pullBank']({ token: adminToken, mapel: 'mtk' }, { fetch: fetchMock });
      assert.equal(res.ok, true);
      assert.equal(res.total, 6);
      assert.equal(res.ditambah, 2);
      assert.equal(res.sudahAda, 2);
      assert.equal(res.ditolak, 2);
      assert.equal(res.errors.length, 2);
      assert.equal(res.selesai, true);
      assert.equal(res.sisa, 0);
      assert.equal(fetchUrl, 'https://raw.githubusercontent.com/dfhstores-design/bank-soal-sd/main/json/kelas-4/mtk.json');
      assert.equal(res.errors.some((e) => e.reason.includes('nomor bab tidak dikenal')), true);
      assert.equal(res.errors.some((e) => e.reason === 'tipe soal tidak dikenal.'), true);

      const pgRow = await query('SELECT type, answer_index, cluster, review_status FROM bank_soal WHERE id = $1', [okPgId]);
      assert.equal(pgRow.rows[0].type, 'multiple-choice');
      assert.equal(pgRow.rows[0].answer_index, 1);
      assert.equal(pgRow.rows[0].cluster, 'erlangga');
      assert.equal(pgRow.rows[0].review_status, 'approved');

      const isianRow = await query('SELECT type, answer_text, cluster FROM bank_soal WHERE id = $1', [okIsianId]);
      assert.equal(isianRow.rows[0].type, 'isian');
      assert.equal(isianRow.rows[0].answer_text, 'jawab');
      assert.equal(isianRow.rows[0].cluster, 'erlangga');
    });

    await t.test('pullBank deadline menghasilkan selesai false', async () => {
      const repo = [
        {
          bab: 'Bab 1',
          id: `${PULL_PREFIX}-deadline-pg`,
          tipe: 'pg',
          pertanyaan: 'Deadline PG cukup panjang',
          pilihan: ['a', 'b', 'c', 'd'],
          jawaban_benar: 'A',
          pembahasan: 'Pembahasan pull cukup',
          rujukan: 'Rujukan pull cukup'
        },
        {
          bab: 'Bab 1',
          id: `${PULL_PREFIX}-deadline-isian`,
          tipe: 'isian',
          pertanyaan: 'Deadline isian cukup panjang',
          jawaban_benar: 'jawab',
          pembahasan: 'Pembahasan pull cukup',
          rujukan: 'Rujukan pull cukup'
        }
      ];

      const fetchMock = async () =>
        new Response(JSON.stringify(repo), { status: 200, headers: { 'Content-Type': 'application/json' } });

      const res = await adminSoalHandlers['admin.pullBank'](
        { token: adminToken, mapel: 'mtk' },
        { fetch: fetchMock, deadlineMs: 0 }
      );
      assert.equal(res.ok, true);
      assert.equal(res.selesai, false);
      assert.equal(res.total, 2);
      assert.equal(res.ditambah, 0);
      assert.equal(res.ditolak, 0);
      assert.equal(res.sudahAda, 0);
      assert.equal(res.sisa, 2);
    });

    await t.test('review upsert dan validasi', async () => {
      const invalidTopic = await adminSoalHandlers['admin.review']({
        token: adminToken,
        topicId: 'topik-ghost',
        status: 'Belum ditinjau'
      });
      assert.equal(invalidTopic.error.code, 'VALIDATION');
      assert.equal(invalidTopic.error.message, 'topicId tidak dikenal.');

      const invalidStatus = await adminSoalHandlers['admin.review']({
        token: adminToken,
        topicId: 'mtk-bilangan',
        status: 'StatusTidakValid'
      });
      assert.equal(invalidStatus.error.code, 'VALIDATION');
      assert.equal(invalidStatus.error.message, 'status harus salah satu: Belum ditinjau, Ditinjau, Diedit.');

      await adminSoalHandlers['admin.review']({
        token: guruToken,
        topicId: 'mtk-bilangan',
        status: 'Belum ditinjau',
        catatan: 'catatan awal'
      });
      await adminSoalHandlers['admin.review']({
        token: adminToken,
        topicId: 'mtk-bilangan',
        status: 'Ditinjau',
        catatan: 'catatan baru'
      });

      const row = await query(
        'SELECT topic_id, status, peninjau, catatan FROM tinjauan WHERE topic_id = $1',
        ['mtk-bilangan']
      );
      assert.equal(row.rows.length, 1);
      assert.equal(row.rows[0].status, 'Ditinjau');
      assert.equal(row.rows[0].peninjau, `${USER_PREFIX}-admin`);
      assert.equal(row.rows[0].catatan, 'catatan baru');

      const audit = await query(`SELECT 1 FROM audit WHERE pelaku = ANY($1::text[]) AND aksi = 'tinjauan_topik'`, [
        USERS.slice(0, 2)
      ]);
      assert.equal(audit.rows.length > 0, true);
    });
  } finally {
    await clearBankRows();
    await query('DELETE FROM indeks_sumber WHERE id = $1', [SOURCE_EXTRA]);
    await query('DELETE FROM sesi WHERE username = ANY($1::text[])', [USERS]);
    await query('DELETE FROM tinjauan WHERE peninjau = ANY($1::text[])', [USERS]);
    await query('DELETE FROM audit WHERE pelaku = ANY($1::text[])', [USERS]);
    await query('DELETE FROM akun WHERE username = ANY($1::text[])', [USERS]);
  }
});
