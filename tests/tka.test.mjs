import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { tkaHandlers } from '../src/lib/server/handlers/tka.ts';
import { query, hashPasswordBaru } from '../src/lib/server/auth.ts';
import { authLogin } from '../src/lib/server/handlers/auth.ts';

process.env.NARANUSA_PEPPER = 'PEPPER-UJI';
if (!process.env.DB_SCHEMA) process.env.DB_SCHEMA = 'naranusa_staging';

const schema = process.env.DB_SCHEMA;
const isProduction = schema === 'naranusa';
const SKIP_DB = !process.env.DATABASE_URL || isProduction;

if (isProduction) {
  test('TKA DB tests skipped (production schema)', () => {
    assert.equal(true, true);
  });
} else {
  const q = query;
  const prefix = 'uji-tka-';
  const randomHex = (bytes = 4) => crypto.randomBytes(bytes).toString('hex');
  const createdUserIds = [];

  async function seedUser(peran = 'murid') {
    const username = prefix + randomHex(4);
    const password_hash = await hashPasswordBaru('Pass-Uji-1');
    await q(
      'INSERT INTO akun (username, password_hash, salt, peran, nama_tampilan) VALUES ($1, $2, $3, $4, $5)',
      [username, password_hash, '', peran, null],
    );
    const login = await authLogin({ action: 'auth.login', username, password: 'Pass-Uji-1' });
    assert.equal(login.ok, true);
    createdUserIds.push(username);
    return { username, token: login.token };
  }

  function makeBankRows(mapel, paket, count, overrides = {}) {
    const rows = [];
    for (let i = 1; i <= count; i++) {
      const id = `${prefix}${mapel}-${paket}-${i}`;
      rows.push({
        id,
        mapel,
        mode: 'tka',
        status: 'lolos',
        bab: 'B1',
        subbab: 'S1',
        sumber: 'uji',
        tipe_soal: 'pg',
        stimulus_id: '',
        pertanyaan: `Soal ${i}`,
        indikator_tka: 'ind-1',
        level: 'level-1',
        kunci: 'A',
        pembahasan: 'pembahasan',
        alternatif: '[]',
        opsi_a: 'A',
        opsi_b: 'B',
        opsi_c: 'C',
        opsi_d: 'D',
        paket: String(paket),
        ...overrides,
      });
    }
    return rows;
  }

  async function seedBank(rows) {
    for (const r of rows) {
      await q(
        `INSERT INTO bank_soal_kelas6
          (id, mapel, mode, status, bab, subbab, sumber, tipe_soal, stimulus_id,
           pertanyaan, indikator_tka, level, kunci, pembahasan, alternatif,
           opsi_a, opsi_b, opsi_c, opsi_d, paket)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [
          r.id, r.mapel, r.mode, r.status, r.bab, r.subbab, r.sumber,
          r.tipe_soal, r.stimulus_id, r.pertanyaan, r.indikator_tka, r.level,
          r.kunci, r.pembahasan, r.alternatif, r.opsi_a, r.opsi_b, r.opsi_c,
          r.opsi_d, r.paket,
        ],
      );
    }
  }

  async function cleanupBankK6(ids) {
    for (const id of ids) {
      await q(`DELETE FROM bank_soal_kelas6 WHERE id = $1`, [id]).catch(() => {});
    }
  }

  async function deleteBankByMapel(mapel) {
    await q(`DELETE FROM bank_soal_kelas6 WHERE mode = 'tka' AND mapel = $1`, [mapel]);
  }

  async function getAttemptFromDb(attemptId) {
    const res = await q(`SELECT * FROM percobaan WHERE attempt_id = $1`, [attemptId]);
    return res.rows[0];
  }

  function buildPerfectAnswers(paketJson) {
    const obj = typeof paketJson === 'string' ? JSON.parse(paketJson) : paketJson;
    const answers = {};
    for (const soal of obj.questions) {
      const tipe = soal.tipe_soal.toLowerCase();
      if (tipe === 'pg') {
        const kunci = soal.kunciRaw.trim().toUpperCase();
        const idxAsli = ['A', 'B', 'C', 'D'].indexOf(kunci);
        const idxTampil = soal.opsiAsliIdx.indexOf(idxAsli);
        answers[soal.id] = idxTampil;
      } else if (tipe === 'mcma') {
        const letters = soal.kunciRaw.split(',').map((x) => x.trim().toUpperCase());
        const indexes = letters.map((h) => soal.opsiAsliIdx.indexOf(['A', 'B', 'C', 'D'].indexOf(h)));
        answers[soal.id] = indexes;
      } else if (tipe === 'kategori') {
        answers[soal.id] = soal.kunciRaw.split(',').map((x) => x.trim());
      } else if (tipe === 'isian') {
        answers[soal.id] = soal.kunciRaw;
      }
    }
    return answers;
  }

  before(async () => {
    if (SKIP_DB) return;
    await q(`DELETE FROM bank_soal_kelas6 WHERE id LIKE '${prefix}%'`);
    await q(`DELETE FROM stimulus_kelas6 WHERE stimulus_id LIKE '${prefix}%'`);
    await q(`DELETE FROM percobaan WHERE username LIKE '${prefix}%'`);
    await q(`DELETE FROM sesi WHERE username LIKE '${prefix}%'`);
    await q(`DELETE FROM langganan WHERE username LIKE '${prefix}%'`);
    await q(`DELETE FROM akses_premium_manual WHERE username LIKE '${prefix}%'`);
    await q(`DELETE FROM akun WHERE username LIKE '${prefix}%'`);
  });

  after(async () => {
    if (SKIP_DB) return;
    await q(`DELETE FROM bank_soal_kelas6 WHERE id LIKE '${prefix}%'`);
    await q(`DELETE FROM stimulus_kelas6 WHERE stimulus_id LIKE '${prefix}%'`);
    await q(`DELETE FROM percobaan WHERE username LIKE '${prefix}%'`);
    await q(`DELETE FROM sesi WHERE username LIKE '${prefix}%'`);
    await q(`DELETE FROM langganan WHERE username LIKE '${prefix}%'`);
    await q(`DELETE FROM akses_premium_manual WHERE username LIKE '${prefix}%'`);
    await q(`DELETE FROM akun WHERE username LIKE '${prefix}%'`);
  });

  test('getPackage: 30 soal, tanpa kunci, durasi 75, jenis tka, paket sesuai', { skip: SKIP_DB }, async () => {
    const user = await seedUser('murid');
    const mapel = 'mtk';
    const paket = '1';
    const rows = makeBankRows(mapel, paket, 30);
    await seedBank(rows);

    try {
      const res = await tkaHandlers['tka.getPackage']({
        token: user.token,
        mapel,
        paket,
      });

      assert.equal(res.ok, true);
      assert.equal(res.durasiMenit, 75);
      assert.equal(res.jenis, 'tka');
      assert.equal(res.paket, paket);
      assert.equal(res.totalSoal, 30);
      assert.equal(res.questions.length, 30);

      for (const q of res.questions) {
        assert.ok(!('kunciRaw' in q));
        assert.ok(!('pembahasan' in q));
        assert.ok(!('opsiAsli' in q));
        assert.ok(!('opsiAsliIdx' in q));
      }

      const dbAttempt = await getAttemptFromDb(res.attemptId);
      assert.equal(dbAttempt.jenis, 'tka');
      const paketJson = typeof dbAttempt.paket_json === 'string'
        ? JSON.parse(dbAttempt.paket_json)
        : dbAttempt.paket_json;
      assert.ok(paketJson.questions.length > 0);
      assert.ok(paketJson.questions[0].kunciRaw);
    } finally {
      await cleanupBankK6(rows.map((r) => r.id));
      await q(`DELETE FROM percobaan WHERE username = $1`, [user.username]);
    }
  });

  test('getPackage: VALIDATION/ FORBIDDEN/ UNAUTHORIZED', { skip: SKIP_DB }, async () => {
    const user = await seedUser('murid');
    const mtkRows = makeBankRows('mtk', '1', 30);
    await seedBank(mtkRows);
    const biRows = makeBankRows('bi', '1', 29);
    await seedBank(biRows);

    try {
      const wrongMapel = await tkaHandlers['tka.getPackage']({
        token: user.token,
        mapel: 'ipa',
        paket: '1',
      });
      assert.equal(wrongMapel.ok, false);
      assert.equal(wrongMapel.error.code, 'VALIDATION');

      const missingPaket = await tkaHandlers['tka.getPackage']({
        token: user.token,
        mapel: 'mtk',
        paket: '99',
      });
      assert.equal(missingPaket.ok, false);
      assert.equal(missingPaket.error.code, 'VALIDATION');
      assert.match(missingPaket.error.message, /Paket tersedia:/);

      const belumLengkap = await tkaHandlers['tka.getPackage']({
        token: user.token,
        mapel: 'bi',
        paket: '1',
      });
      assert.equal(belumLengkap.ok, false);
      assert.equal(belumLengkap.error.code, 'TKA_BELUM_LENGKAP');

      const ortu = await seedUser('orang_tua');
      const forbidden = await tkaHandlers['tka.getPackage']({
        token: ortu.token,
        mapel: 'mtk',
        paket: '1',
      });
      assert.equal(forbidden.ok, false);
      assert.equal(forbidden.error.code, 'FORBIDDEN');

      const unauthorized = await tkaHandlers['tka.getPackage']({
        mapel: 'mtk',
        paket: '1',
      });
      assert.equal(unauthorized.ok, false);
      assert.equal(unauthorized.error.code, 'UNAUTHORIZED');
    } finally {
      await cleanupBankK6([
        ...mtkRows.map((r) => r.id),
        ...biRows.map((r) => r.id),
      ]);
    }
  });

  test('getPackage BI: stimulus berurutan dan isian maks 5', { skip: SKIP_DB }, async () => {
    const user = await seedUser('murid');
    const mapel = 'bi';
    const paket = '1';

    await q(`DELETE FROM stimulus_kelas6 WHERE stimulus_id LIKE '${prefix}%'`);
    const stimIds = [`${prefix}stim-1`, `${prefix}stim-2`];
    for (const sid of stimIds) {
      await q(
        `INSERT INTO stimulus_kelas6 (stimulus_id, jenis, isi)
         VALUES ($1, 'teks', $2)`,
        [sid, `Stimulus ${sid}`],
      );
    }

    const rows = [];
    for (let i = 1; i <= 20; i++) {
      rows.push(...makeBankRows(mapel, paket, 1, { id: `${prefix}bi-1-${i}`, stimulus_id: stimIds[0] }));
    }
    for (let i = 21; i <= 25; i++) {
      rows.push(...makeBankRows(mapel, paket, 1, {
        id: `${prefix}bi-1-${i}`,
        stimulus_id: stimIds[1],
      }));
    }
    for (let i = 26; i <= 33; i++) {
      rows.push(...makeBankRows(mapel, paket, 1, {
        id: `${prefix}bi-1-${i}`,
        tipe_soal: 'isian',
        stimulus_id: '',
        kunci: 'jawaban',
      }));
    }

    await seedBank(rows);

    try {
      const res = await tkaHandlers['tka.getPackage']({ token: user.token, mapel, paket });
      assert.equal(res.ok, true);
      const orderedStimulusIds = res.questions
        .map((q) => q.stimulus_id)
        .filter((sid) => sid);
      const uniq = [];
      for (const sid of orderedStimulusIds) {
        if (uniq[uniq.length - 1] !== sid) uniq.push(sid);
      }
      assert.equal(uniq.length, 2);
      const isianCount = res.questions.filter((q) => q.tipe_soal === 'isian').length;
      assert.ok(isianCount <= 5);
    } finally {
      await cleanupBankK6(rows.map((r) => r.id));
      await q(`DELETE FROM stimulus_kelas6 WHERE stimulus_id LIKE '${prefix}%'`);
    }
  });

  test('submit perfect: skor 100, kunci tampil, pembahasan, perIndikator', { skip: SKIP_DB }, async () => {
    const user = await seedUser('murid');
    const mapel = 'mtk';
    const paket = '1';
    const rows = makeBankRows(mapel, paket, 30);
    await seedBank(rows);

    try {
      const get = await tkaHandlers['tka.getPackage']({ token: user.token, mapel, paket });
      assert.equal(get.ok, true);

      const dbAttempt = await getAttemptFromDb(get.attemptId);
      const paketJson = typeof dbAttempt.paket_json === 'string'
        ? JSON.parse(dbAttempt.paket_json)
        : dbAttempt.paket_json;
      const jawaban = buildPerfectAnswers(paketJson);

      const submit = await tkaHandlers['tka.submit']({
        token: user.token,
        attemptId: get.attemptId,
        jawaban,
      });
      assert.equal(submit.ok, true);
      assert.equal(submit.skor, 100);
      assert.equal(submit.benar, 30);
      assert.equal(submit.total, 30);
      assert.equal(submit.hasOwnProperty('perBab'), false);
      assert.equal(submit.hasOwnProperty('durasiDetik'), false);

      assert.equal(submit.hasil.length, 30);
      for (const h of submit.hasil) {
        assert.ok(h.benar);
        assert.ok(h.kunci);
        assert.ok(h.pembahasan);
      }

      assert.deepEqual(submit.skorPerIndikator, {
        'ind-1': { benar: 30, total: 30 },
      });

      const afterAttempt = await getAttemptFromDb(get.attemptId);
      assert.ok(afterAttempt.selesai_pada);
      assert.notEqual(afterAttempt.jawaban_json, null);
    } finally {
      await cleanupBankK6(rows.map((r) => r.id));
    }
  });

  test('submit partial: sebagian salah/kosong, skor sesuai rumus', { skip: SKIP_DB }, async () => {
    const user = await seedUser('murid');
    const mapel = 'mtk';
    const paket = '1';
    const rows = makeBankRows(mapel, paket, 30);
    await seedBank(rows);

    try {
      const get = await tkaHandlers['tka.getPackage']({ token: user.token, mapel, paket });
      assert.equal(get.ok, true);

      const dbAttempt = await getAttemptFromDb(get.attemptId);
      const paketJson = typeof dbAttempt.paket_json === 'string'
        ? JSON.parse(dbAttempt.paket_json)
        : dbAttempt.paket_json;
      const perfect = buildPerfectAnswers(paketJson);

      let count = 0;
      let expectedBenar = 0;
      const partial = {};
      for (const [id, jawab] of Object.entries(perfect)) {
        if (count < 5) {
          partial[id] = jawab;
          expectedBenar += 1;
        } else if (count < 10) {
          if (typeof jawab === 'number') {
            partial[id] = (jawab + 1) % 4;
          } else {
            partial[id] = 'salah';
          }
        }
        count++;
        if (count >= 10) break;
      }

      const submit = await tkaHandlers['tka.submit']({
        token: user.token,
        attemptId: get.attemptId,
        jawaban: partial,
      });
      assert.equal(submit.ok, true);
      assert.equal(submit.total, 30);
      assert.equal(submit.benar, expectedBenar);
      assert.equal(submit.skor, Math.round((expectedBenar / 30) * 1000) / 10);
      assert.ok(submit.skor < 100);
    } finally {
      await cleanupBankK6(rows.map((r) => r.id));
    }
  });

  test('submit ganda/not found/jawaban bukan objek', { skip: SKIP_DB }, async () => {
    const user = await seedUser('murid');
    const mapel = 'mtk';
    const paket = '1';
    const rows = makeBankRows(mapel, paket, 30);
    await seedBank(rows);

    try {
      const get = await tkaHandlers['tka.getPackage']({ token: user.token, mapel, paket });
      const dbAttempt = await getAttemptFromDb(get.attemptId);
      const paketJson = typeof dbAttempt.paket_json === 'string'
        ? JSON.parse(dbAttempt.paket_json)
        : dbAttempt.paket_json;
      const jawaban = buildPerfectAnswers(paketJson);

      const first = await tkaHandlers['tka.submit']({
        token: user.token,
        attemptId: get.attemptId,
        jawaban,
      });
      assert.equal(first.ok, true);

      const second = await tkaHandlers['tka.submit']({
        token: user.token,
        attemptId: get.attemptId,
        jawaban,
      });
      assert.equal(second.ok, false);
      assert.equal(second.error.code, 'VALIDATION');
      assert.equal(second.error.message, 'Paket ini sudah dikumpulkan.');

      const notFound = await tkaHandlers['tka.submit']({
        token: user.token,
        attemptId: 'not-found',
        jawaban,
      });
      assert.equal(notFound.ok, false);
      assert.equal(notFound.error.code, 'NOT_FOUND');

      const invalid = await tkaHandlers['tka.submit']({
        token: user.token,
        attemptId: get.attemptId,
        jawaban: [],
      });
      assert.equal(invalid.ok, false);
      assert.equal(invalid.error.code, 'VALIDATION');
    } finally {
      await cleanupBankK6(rows.map((r) => r.id));
    }
  });

  test('submit overdue/cepat + tidak menulis riwayat/progres', { skip: SKIP_DB }, async () => {
    const user = await seedUser('murid');
    const mapel = 'mtk';
    const paket = '1';
    const rows = makeBankRows(mapel, paket, 30);
    await seedBank(rows);

    try {
      const get = await tkaHandlers['tka.getPackage']({ token: user.token, mapel, paket });
      const attemptId = get.attemptId;
      const beforeRiwayat = await q(
        `SELECT count(*)::int AS c FROM riwayat_jawaban WHERE username = $1`,
        [user.username],
      );
      const beforeProgres = await q(
        `SELECT count(*)::int AS c FROM progres WHERE username = $1`,
        [user.username],
      );

      await q(
        `UPDATE percobaan
         SET mulai_pada = now() - interval '76 minutes'
         WHERE attempt_id = $1 AND username = $2`,
        [attemptId, user.username],
      );
      await q(
        `UPDATE percobaan
         SET paket_json = jsonb_set(paket_json, '{mulaiPada}', to_jsonb(to_char(now() - interval '76 minutes', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
         WHERE attempt_id = $1`,
        [attemptId],
      );

      const dbAttempt = await getAttemptFromDb(attemptId);
      const paketJson = typeof dbAttempt.paket_json === 'string'
        ? JSON.parse(dbAttempt.paket_json)
        : dbAttempt.paket_json;
      const jawaban = buildPerfectAnswers(paketJson);

      const submit = await tkaHandlers['tka.submit']({ token: user.token, attemptId, jawaban });
      assert.equal(submit.ok, true);
      assert.equal(submit.terlambat, true);

      const afterRiwayat = await q(
        `SELECT count(*)::int AS c FROM riwayat_jawaban WHERE username = $1`,
        [user.username],
      );
      const afterProgres = await q(
        `SELECT count(*)::int AS c FROM progres WHERE username = $1`,
        [user.username],
      );
      assert.equal(beforeRiwayat.rows[0].c, afterRiwayat.rows[0].c);
      assert.equal(beforeProgres.rows[0].c, afterProgres.rows[0].c);

      const get2 = await tkaHandlers['tka.getPackage']({ token: user.token, mapel, paket });
      const dbAttempt2 = await getAttemptFromDb(get2.attemptId);
      const paketJson2 = typeof dbAttempt2.paket_json === 'string'
        ? JSON.parse(dbAttempt2.paket_json)
        : dbAttempt2.paket_json;
      const jawaban2 = buildPerfectAnswers(paketJson2);
      const submitCepat = await tkaHandlers['tka.submit']({
        token: user.token,
        attemptId: get2.attemptId,
        jawaban: jawaban2,
      });
      assert.equal(submitCepat.ok, true);
      assert.equal(submitCepat.terlambat, false);
    } finally {
      await cleanupBankK6(rows.map((r) => r.id));
    }
  });

  test('penilaian tipe PG + isian lewat submit penuh', { skip: SKIP_DB }, async () => {
    const user = await seedUser('murid');
    const mapel = 'mtk';
    const paket = '1';
    const pgRows = makeBankRows(mapel, paket, 29);
    const isianRow = {
      id: `${prefix}mtk-1-99`,
      mapel,
      mode: 'tka',
      status: 'lolos',
      bab: 'B1',
      subbab: 'S1',
      sumber: 'uji',
      tipe_soal: 'isian',
      stimulus_id: '',
      pertanyaan: '1/2 = ?',
      indikator_tka: 'ind-isian',
      level: 'level',
      kunci: '0,5',
      pembahasan: 'pembahasan',
      alternatif: JSON.stringify(['1/2']),
      opsi_a: '', opsi_b: '', opsi_c: '', opsi_d: '',
      paket: '1',
    };
    const rows = [...pgRows, isianRow];
    await seedBank(rows);

    try {
      const get = await tkaHandlers['tka.getPackage']({ token: user.token, mapel, paket });
      assert.equal(get.ok, true);

      const dbAttempt = await getAttemptFromDb(get.attemptId);
      const paketJson = typeof dbAttempt.paket_json === 'string'
        ? JSON.parse(dbAttempt.paket_json)
        : dbAttempt.paket_json;
      const jawaban = buildPerfectAnswers(paketJson);
      jawaban[`${prefix}mtk-1-99`] = '0,5';

      const submit = await tkaHandlers['tka.submit']({
        token: user.token,
        attemptId: get.attemptId,
        jawaban,
      });
      assert.equal(submit.ok, true);
      assert.equal(submit.skor, 100);
    } finally {
      await cleanupBankK6(rows.map((r) => r.id));
    }
  });

  test('followUp: tanpa TKA selesai VALIDATION; setelah selesai 5 soal', { skip: SKIP_DB }, async () => {
    const user = await seedUser('murid');
    const mapel = 'mtk';
    const paket = '1';

    await deleteBankByMapel(mapel);

    const errRes = await tkaHandlers['tka.followUp']({ token: user.token, mapel });
    assert.equal(errRes.ok, false);
    assert.equal(errRes.error.code, 'VALIDATION');
    assert.equal(errRes.error.message, 'Kerjakan simulasi TKA dulu sebelum latihan lanjutan.');

    const rows = [
      ...makeBankRows(mapel, paket, 10).map((r, i) => ({
        ...r,
        indikator_tka: i < 5 ? 'lemah' : 'kuat',
      })),
      ...makeBankRows(mapel, paket, 20).map((r, i) => ({
        ...r,
        id: `${prefix}mtk-1-b-${i}`,
        indikator_tka: i < 5 ? 'lemah' : 'kuat',
      })),
    ];
    await seedBank(rows);

    try {
      const get = await tkaHandlers['tka.getPackage']({ token: user.token, mapel, paket });
      const dbAttempt = await getAttemptFromDb(get.attemptId);
      const paketJson = typeof dbAttempt.paket_json === 'string'
        ? JSON.parse(dbAttempt.paket_json)
        : dbAttempt.paket_json;
      const jawaban = buildPerfectAnswers(paketJson);

      // buat indikator 'lemah' rasio rendah
      for (const soal of paketJson.questions) {
        if (soal.indikator_tka === 'lemah') {
          jawaban[soal.id] = 'salah';
        }
      }

      const submit = await tkaHandlers['tka.submit']({
        token: user.token,
        attemptId: get.attemptId,
        jawaban,
      });
      assert.equal(submit.ok, true);

      const follow = await tkaHandlers['tka.followUp']({ token: user.token, mapel });
      assert.equal(follow.ok, true);
      assert.equal(follow.jenis, 'followup');
      assert.equal(follow.durasiMenit, 15);
      assert.equal(follow.hasOwnProperty('paket'), false);
      assert.equal(follow.questions.length, 5);
      assert.equal(follow.totalSoal, 5);

      const ids = follow.questions.map((q) => q.id);
      assert.equal(new Set(ids).size, 5);
      assert.ok(follow.questions.some((q) => q.indikator_tka === 'lemah'));

      const followAttempt = await getAttemptFromDb(follow.attemptId);
      assert.equal(followAttempt.jenis, 'followup');
    } finally {
      await deleteBankByMapel(mapel);
    }
  });

  test('followUp: FORBIDDEN, VALIDATION mapel salah', { skip: SKIP_DB }, async () => {
    const ortu = await seedUser('orang_tua');
    const res1 = await tkaHandlers['tka.followUp']({ token: ortu.token, mapel: 'mtk' });
    assert.equal(res1.ok, false);
    assert.equal(res1.error.code, 'FORBIDDEN');

    const murid = await seedUser('murid');
    const res2 = await tkaHandlers['tka.followUp']({ token: murid.token, mapel: 'ipa' });
    assert.equal(res2.ok, false);
    assert.equal(res2.error.code, 'VALIDATION');
    assert.equal(res2.error.message, 'mapel harus "bi" atau "mtk".');
  });
}
