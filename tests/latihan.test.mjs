import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

process.env.NARANUSA_PEPPER = 'PEPPER-UJI';

// ---------- UNIT: helper murni (tanpa DB) ----------

const latihan = await import('../src/lib/server/handlers/latihan.ts');
const {
  normalizeIsianJawaban,
  isianJawabanBenar,
  parseChoices,
  parseAlternatives,
  parseSourceIds,
  shuffleArray,
  normalisasiDurasiDetik,
  normalisasiWaktu,
  ambilDetik,
  judulTopik,
} = latihan;

test('unit: normalizeIsianJawaban pecahan/koma/ribuan', () => {
  assert.equal(normalizeIsianJawaban('1/2'), '0.5');
  assert.equal(normalizeIsianJawaban(' 1 / 4 '), '0.25');
  assert.equal(normalizeIsianJawaban('1,5'), '1.5');
  assert.equal(normalizeIsianJawaban('1.000'), '1000');
  assert.equal(normalizeIsianJawaban('1.000.000'), '1000000');
  assert.equal(normalizeIsianJawaban(' 2 '), '2');
  assert.equal(normalizeIsianJawaban(''), '');
});

test('unit: isianJawabanBenar memakai normalisasi + alternatif', () => {
  assert.equal(isianJawabanBenar('1/2', '0,5', []), true);
  assert.equal(isianJawabanBenar('0.5', '1/2', []), true);
  assert.equal(isianJawabanBenar('setengah', '0,5', ['setengah']), true);
  assert.equal(isianJawabanBenar('3', '0,5', []), false);
  assert.equal(isianJawabanBenar('', '0,5', []), false);
  assert.equal(isianJawabanBenar('1.000', '1000', []), true);
});

test('unit: parseChoices hanya menerima array 4 string', () => {
  assert.deepEqual(parseChoices('["A","B","C","D"]'), ['A', 'B', 'C', 'D']);
  assert.deepEqual(parseChoices(['A', 'B', 'C', 'D']), ['A', 'B', 'C', 'D']);
  assert.equal(parseChoices('["A","B","C"]'), null);
  assert.equal(parseChoices('bukan-json'), null);
  assert.equal(parseChoices(null), null);
});

test('unit: parseAlternatives + parseSourceIds', () => {
  assert.deepEqual(parseAlternatives('["x","y"]'), ['x', 'y']);
  assert.deepEqual(parseAlternatives('bukan-json'), []);
  assert.deepEqual(parseAlternatives(''), []);
  assert.deepEqual(parseSourceIds('["s1","s2"]'), ['s1', 's2']);
  assert.deepEqual(parseSourceIds(null), []);
});

test('unit: shuffleArray mengembalikan salinan acak tanpa mengubah input', () => {
  const asal = [1, 2, 3, 4, 5, 6, 7, 8];
  const acak = shuffleArray(asal);
  assert.deepEqual(asal, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual([...acak].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.notEqual(acak, asal);
});

test('unit: normalisasiDurasiDetik / normalisasiWaktu / ambilDetik', () => {
  assert.equal(normalisasiDurasiDetik(60), 60);
  assert.equal(normalisasiDurasiDetik(-1), null);
  assert.equal(normalisasiDurasiDetik(86401), null);
  assert.equal(normalisasiDurasiDetik('60'), null);
  assert.deepEqual(normalisasiWaktu({ a: 5, b: -1, c: 99999, d: 'x' }, 60), { a: 5 });
  assert.deepEqual(normalisasiWaktu({ a: 70 }, 60), {});
  assert.equal(ambilDetik({ a: 5 }, 'a'), 5);
  assert.equal(ambilDetik({ a: 5 }, 'b'), null);
  assert.equal(ambilDetik(null, 'a'), null);
});

test('unit: judulTopik dikenal vs fallback topicId', () => {
  assert.equal(judulTopik('matematika', 'mtk-bilangan'), 'Bilangan sampai 10.000');
  assert.equal(judulTopik('matematika', 'topik-tidak-ada'), 'topik-tidak-ada');
});

// ---------- TES DB ----------

const DB_URL = process.env.DATABASE_URL;
const SKIP_DB = !DB_URL;
const SKIP_DB_PESAN = 'DATABASE_URL tidak diset — tes DB dilewati.';

if (!SKIP_DB) {
  if (!process.env.DB_SCHEMA) process.env.DB_SCHEMA = 'naranusa_staging';
  if (process.env.DB_SCHEMA === 'naranusa') {
    test('tes DB dilewati karena DB_SCHEMA=naranusa (produksi)', (t) => {
      t.skip('DB_SCHEMA=naranusa (produksi) — tes DB tidak dijalankan.');
    });
  } else {
    const auth = await import('../src/lib/server/auth.ts');
    const { query, hashPasswordBaru } = auth;

    // Sapu sisa run sebelumnya (prefix uji-f1-) supaya rerun hermetis.
    before(async () => {
      for (const sql of [
        "DELETE FROM riwayat_jawaban WHERE username LIKE 'uji-f1-%'",
        "DELETE FROM percobaan WHERE username LIKE 'uji-f1-%'",
        "DELETE FROM sesi WHERE username LIKE 'uji-f1-%'",
        "DELETE FROM audit WHERE pelaku LIKE 'uji-f1-%'",
        "DELETE FROM bank_soal WHERE id LIKE 'uji-f1-%'",
        "DELETE FROM bank_soal_kelas6 WHERE id LIKE 'uji-f1-%'",
        "DELETE FROM daftar_isi_kelas6 WHERE mapel = 'mtk' AND bab LIKE 'Bab Uji%'",
        "DELETE FROM latihan_mode_kelas6 WHERE mapel = 'mtk' AND bab_daftar::text LIKE '%Bab Uji%'",
        "DELETE FROM latihan_mode WHERE mapel = 'matematika' AND mode = 'uts-ganjil' AND topik_id_daftar::text LIKE '%mtk-bilangan%'",
        "DELETE FROM langganan WHERE username LIKE 'uji-f1-%'",
        "DELETE FROM akses_premium_manual WHERE username LIKE 'uji-f1-%'",
        "DELETE FROM akun WHERE username LIKE 'uji-f1-%'",
      ]) {
        try { await query(sql); } catch {}
      }
    });
    const authHandlers = await import('../src/lib/server/handlers/auth.ts');
    const latihanK6 = await import('../src/lib/server/handlers/latihan-k6.ts');

    const prefix = () => 'uji-f1-' + randomBytes(4).toString('hex');

    async function seedMurid() {
      const username = prefix();
      const password_hash = await hashPasswordBaru('Pass-Uji-1');
      await query(
        'INSERT INTO akun (username, password_hash, salt, peran, nama_tampilan) VALUES ($1, $2, $3, $4, $5)',
        [username, password_hash, '', 'murid', null]
      );
      const login = await authHandlers.authLogin({ action: 'auth.login', username, password: 'Pass-Uji-1' });
      assert.equal(login.ok, true);
      return { username, token: login.token };
    }

    async function cleanupAkun(username) {
      try { await query('DELETE FROM riwayat_jawaban WHERE username = $1', [username]); } catch {}
      try { await query('DELETE FROM percobaan WHERE username = $1', [username]); } catch {}
      try { await query('DELETE FROM sesi WHERE username = $1', [username]); } catch {}
      try { await query('DELETE FROM audit WHERE pelaku = $1', [username]); } catch {}
      try { await query('DELETE FROM akun WHERE username = $1', [username]); } catch {}
    }

    async function cleanupBankK4(ids) {
      for (const id of ids) {
        try { await query('DELETE FROM bank_soal WHERE id = $1', [id]); } catch {}
      }
    }

    async function cleanupBankK6(ids) {
      for (const id of ids) {
        try { await query('DELETE FROM bank_soal_kelas6 WHERE id = $1', [id]); } catch {}
      }
      try { await query("DELETE FROM daftar_isi_kelas6 WHERE mapel = 'mtk' AND bab LIKE 'Bab Uji%'"); } catch {}
      try { await query("DELETE FROM latihan_mode_kelas6 WHERE mapel = 'mtk' AND bab_daftar::text LIKE '%Bab Uji%'"); } catch {}
    }

    // Seed 12 soal K4: 8 PG + 4 isian, topik mtk-bilangan, cluster bebas.
    async function seedBankK4(tag) {
      const ids = [];
      const rows = [];
      for (let i = 0; i < 8; i++) {
        const id = `${tag}-pg${i}`;
        ids.push(id);
        rows.push({ id, type: 'multiple-choice', answer_index: i % 4, answer_text: null });
      }
      for (let i = 0; i < 4; i++) {
        const id = `${tag}-is${i}`;
        ids.push(id);
        rows.push({ id, type: 'isian', answer_index: null, answer_text: String(10 + i) });
      }
      for (const r of rows) {
        await query(
          `INSERT INTO bank_soal (id, subject_id, topic_id, type, stem, choices, answer_index,
             explanation, source_ids, source_locator, cp_ref, atp_goal_id, difficulty, version,
             cluster, answer_text, alternatives, learner_availability, review_status)
           VALUES ($1, 'matematika', 'mtk-bilangan', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'available', NULL)`,
          [
            r.id, r.type, 'Soal ' + r.id,
            r.type === 'multiple-choice' ? JSON.stringify(['A', 'B', 'C', 'D']) : null,
            r.answer_index, 'Penjelasan ' + r.id, JSON.stringify([]), '',
            '', '', '', 1, 'bebas', r.answer_text, JSON.stringify([]),
          ]
        );
      }
      return ids;
    }

    test('DB K4: getTopikK4 mengembalikan bab + topik dengan hitungan', async () => {
      const { username, token } = await seedMurid();
      const tag = 'uji-f1-lat-' + randomBytes(3).toString('hex');
      const ids = await seedBankK4(tag);
      try {
        const res = await latihan.latihanGetTopikK4({ action: 'latihan.getTopikK4', token, subjectId: 'matematika' });
        assert.equal(res.ok, true);
        const bab1 = res.bab.find((b) => b.bab === 'Bab 1 · Bilangan Cacah sampai 10.000');
        assert.ok(bab1, 'bab 1 harus ada');
        const topik = bab1.topik.find((t) => t.topicId === 'mtk-bilangan');
        assert.ok(topik);
        assert.equal(topik.jumlahPg, 8);
        assert.equal(topik.jumlahIsian, 4);

        const salah = await latihan.latihanGetTopikK4({ action: 'latihan.getTopikK4', token, subjectId: 'tidak-ada' });
        assert.equal(salah.ok, false);
        assert.equal(salah.error.code, 'VALIDATION');

        const tanpaToken = await latihan.latihanGetTopikK4({ action: 'latihan.getTopikK4', subjectId: 'matematika' });
        assert.equal(tanpaToken.ok, false);
        assert.equal(tanpaToken.error.code, 'UNAUTHORIZED');
      } finally {
        await cleanupAkun(username);
        await cleanupBankK4(ids);
      }
    });

    test('DB K4: getPaketK4 tanpa kunci, cap isian 3 untuk jumlah 10', async () => {
      const { username, token } = await seedMurid();
      const tag = 'uji-f1-lat-' + randomBytes(3).toString('hex');
      const ids = await seedBankK4(tag);
      try {
        const res = await latihan.latihanGetPaketK4({
          action: 'latihan.getPaketK4', token, subjectId: 'matematika',
          topicIds: ['mtk-bilangan'], jumlah: 10,
        });
        assert.equal(res.ok, true);
        assert.equal(res.questions.length, 10);
        assert.equal(res.jumlahDiminta, 10);
        assert.equal(res.jumlahDiberi, 10);
        assert.equal(res.jumlahIsianDiminta, 3);
        assert.equal(res.kurang, false);
        const nIsian = res.questions.filter((q) => q.type === 'isian').length;
        assert.ok(nIsian <= 3, 'isian tidak boleh lebih dari 3, dapat ' + nIsian);
        // Paket TIDAK BOLEH memuat kunci/jawaban/penjelasan.
        for (const q of res.questions) {
          assert.equal('answer_index' in q, false);
          assert.equal('explanation' in q, false);
          assert.equal('kunci' in q, false);
          assert.equal('answer_text' in q, false);
        }
        const salahJumlah = await latihan.latihanGetPaketK4({
          action: 'latihan.getPaketK4', token, subjectId: 'matematika',
          topicIds: ['mtk-bilangan'], jumlah: 5,
        });
        assert.equal(salahJumlah.ok, false);
        assert.equal(salahJumlah.error.code, 'VALIDATION');
        assert.equal(salahJumlah.error.message, 'jumlah harus 10, 15, atau 20.');
      } finally {
        await cleanupAkun(username);
        await cleanupBankK4(ids);
      }
    });

    test('DB K4: kumpulK4 menilai + mengembalikan kunci, TANPA menulis riwayat/progres', async () => {
      const { username, token } = await seedMurid();
      const tag = 'uji-f1-lat-' + randomBytes(3).toString('hex');
      const ids = await seedBankK4(tag);
      try {
        const paket = await latihan.latihanGetPaketK4({
          action: 'latihan.getPaketK4', token, subjectId: 'matematika',
          topicIds: ['mtk-bilangan'], jumlah: 10,
        });
        assert.equal(paket.ok, true);
        const jawaban = {};
        let benarHarap = 0;
        for (const q of paket.questions) {
          if (q.type === 'multiple-choice') {
            // Jawab benar: cari index jawaban dari seed (answer_index = nomor urut % 4).
            const n = Number(q.id.split('-pg')[1]);
            jawaban[q.id] = n % 4;
            benarHarap++;
          } else {
            jawaban[q.id] = 'salah-sengaja';
          }
        }
        const sebelum = await query('SELECT count(*)::int AS n FROM riwayat_jawaban WHERE username = $1', [username]);
        const sebelumProgres = await query('SELECT count(*)::int AS n FROM progres WHERE username = $1', [username]);

        const res = await latihan.latihanKumpulK4({
          action: 'latihan.kumpulK4', token, subjectId: 'matematika',
          questionIds: paket.questions.map((q) => q.id), jawaban,
          mode: 'uts-ganjil', topicIds: ['mtk-bilangan'],
        });
        assert.equal(res.ok, true);
        assert.equal(res.benar, benarHarap);
        assert.equal(res.total, 10);
        assert.ok(res.perJenis.pg && res.perJenis.isian, 'perJenis harus punya pg + isian');
        assert.equal(res.perJenis.pg.total + res.perJenis.isian.total, 10);
        assert.equal(res.mode, 'uts-ganjil');
        assert.deepEqual(res.topicIds, ['mtk-bilangan']);
        assert.equal(res.perTopik[0].title, 'Bilangan sampai 10.000');
        // Kunci + pembahasan HANYA muncul setelah kumpul.
        for (const h of res.hasil) {
          assert.ok(typeof h.kunci === 'string' && h.kunci.length > 0);
          assert.ok(typeof h.pembahasan === 'string');
        }
        // GAS: kumpul K4 tidak menulis Sheet apa pun — riwayat/progres tetap.
        const sesudah = await query('SELECT count(*)::int AS n FROM riwayat_jawaban WHERE username = $1', [username]);
        const sesudahProgres = await query('SELECT count(*)::int AS n FROM progres WHERE username = $1', [username]);
        assert.equal(sesudah.rows[0].n, sebelum.rows[0].n);
        assert.equal(sesudahProgres.rows[0].n, sebelumProgres.rows[0].n);

        const duplikat = await latihan.latihanKumpulK4({
          action: 'latihan.kumpulK4', token, subjectId: 'matematika',
          questionIds: [paket.questions[0].id, paket.questions[0].id], jawaban: {},
        });
        assert.equal(duplikat.ok, false);
        assert.equal(duplikat.error.code, 'VALIDATION');
      } finally {
        await cleanupAkun(username);
        await cleanupBankK4(ids);
      }
    });

    test('DB K4: rotasi v2 — benar disisihkan dulu, salah masuk fresh, top-up tertua dulu', async () => {
      const { username, token } = await seedMurid();
      const tag = 'uji-f1-lat-' + randomBytes(3).toString('hex');
      const ids = await seedBankK4(tag); // pg0..7, is0..3 (12 soal)
      try {
        // Tandai pg0..pg3 benar (waktu menaik), pg4 salah terakhir.
        const base = Date.now();
        const riwayat = [
          [ids[0], true, new Date(base + 1000).toISOString()],
          [ids[1], true, new Date(base + 2000).toISOString()],
          [ids[2], true, new Date(base + 3000).toISOString()],
          [ids[3], true, new Date(base + 4000).toISOString()],
          [ids[4], false, new Date(base + 5000).toISOString()],
        ];
        for (const [qid, benar, waktu] of riwayat) {
          await query(
            'INSERT INTO riwayat_jawaban (username, question_id, topic_id, benar, dijawab_pada) VALUES ($1, $2, $3, $4, $5)',
            [username, qid, 'mtk-bilangan', benar, waktu]
          );
        }
        const res = await latihan.latihanGetPaketK4({
          action: 'latihan.getPaketK4', token, subjectId: 'matematika',
          topicIds: ['mtk-bilangan'], jumlah: 10,
        });
        assert.equal(res.ok, true);
        assert.equal(res.questions.length, 10);
        const dapat = new Set(res.questions.map((q) => q.id));
        // Cap isian jumlah 10 = 3: hanya 3 dari 4 isian fresh yang masuk.
        const isianDapat = res.questions.filter((q) => q.type === 'isian');
        assert.equal(isianDapat.length, 3);
        for (const q of isianDapat) {
          assert.ok([ids[8], ids[9], ids[10], ids[11]].includes(q.id), 'isian paket harus dari fresh');
        }
        // Semua PG fresh harus ada (pg4..pg7 — pg4 terakhirnya salah = fresh).
        for (const id of [ids[4], ids[5], ids[6], ids[7]]) {
          assert.ok(dapat.has(id), 'soal fresh ' + id + ' harus ada di paket');
        }
        // Top-up 3 dari yang benar, tertua dulu: pg0, pg1, pg2. pg3 tersisih.
        assert.ok(dapat.has(ids[0]), 'top-up tertua pg0 harus ada');
        assert.ok(dapat.has(ids[1]), 'top-up pg1 harus ada');
        assert.ok(dapat.has(ids[2]), 'top-up pg2 harus ada');
        assert.equal(dapat.has(ids[3]), false);
      } finally {
        await cleanupAkun(username);
        await cleanupBankK4(ids);
      }
    });

    test('DB K4: mode uts-ganjil hanya memakai soal cluster erlangga', async () => {
      const { username, token } = await seedMurid();
      const tag = 'uji-f1-lat-' + randomBytes(3).toString('hex');
      const ids = await seedBankK4(tag);
      try {
        await query(
          "UPDATE bank_soal SET cluster = 'erlangga' WHERE id = $1",
          [ids[0]]
        );
        await query(
          "UPDATE bank_soal SET cluster = 'erlangga' WHERE id = $1",
          [ids[8]]
        );
        await query(
          'INSERT INTO latihan_mode (mapel, mode, topik_id_daftar) VALUES ($1, $2, $3::jsonb)',
          ['matematika', 'uts-ganjil', JSON.stringify(['mtk-bilangan'])]
        );
        const res = await latihan.latihanGetTopikK4({ action: 'latihan.getTopikK4', token, subjectId: 'matematika' });
        assert.equal(res.ok, true);
        const mode = res.mode.find((m) => m.id === 'uts-ganjil');
        assert.ok(mode, 'mode uts-ganjil harus ada');
        assert.equal(mode.jumlahPg, 1);
        assert.equal(mode.jumlahIsian, 1);

        const paket = await latihan.latihanGetPaketK4({
          action: 'latihan.getPaketK4', token, subjectId: 'matematika',
          topicIds: ['mtk-bilangan'], jumlah: 10, mode: 'uts-ganjil',
        });
        assert.equal(paket.ok, true);
        assert.equal(paket.kurang, true);
        assert.deepEqual(paket.questions.map((q) => q.id).sort(), [ids[0], ids[8]].sort());
      } finally {
        await cleanupAkun(username);
        try { await query("DELETE FROM latihan_mode WHERE mapel = 'matematika' AND mode = 'uts-ganjil' AND topik_id_daftar::text LIKE '%mtk-bilangan%'"); } catch {}
        await cleanupBankK4(ids);
      }
    });

    test('DB K4: peran orang_tua ditolak FORBIDDEN oleh handler murid', async () => {
      const username = prefix();
      const password_hash = await hashPasswordBaru('Pass-Uji-1');
      await query(
        'INSERT INTO akun (username, password_hash, salt, peran, nama_tampilan) VALUES ($1, $2, $3, $4, $5)',
        [username, password_hash, '', 'orang_tua', null]
      );
      try {
        const login = await authHandlers.authLogin({ action: 'auth.login', username, password: 'Pass-Uji-1' });
        assert.equal(login.ok, true);
        const res = await latihan.latihanGetTopikK4({ action: 'latihan.getTopikK4', token: login.token, subjectId: 'matematika' });
        assert.equal(res.ok, false);
        assert.equal(res.error.code, 'FORBIDDEN');
      } finally {
        await cleanupAkun(username);
      }
    });

    // ---------- K6 ----------

    async function seedBankK6(tag) {
      const ids = [];
      // Bab Uji 1: 8 PG + 4 isian, subbab 'Sub Uji 1', sumber Volume 1.
      for (let i = 0; i < 8; i++) {
        const id = `${tag}-pg${i}`;
        ids.push(id);
        await query(
          `INSERT INTO bank_soal_kelas6 (id, mapel, mode, status, bab, subbab, sumber, tipe_soal,
             stimulus_id, pertanyaan, indikator_tka, level, kunci, pembahasan, alternatif,
             opsi_a, opsi_b, opsi_c, opsi_d, paket)
           VALUES ($1, 'mtk', 'latihan', 'lolos', 'Bab Uji 1', 'Sub Uji 1', 'Belajar Bersama Temanmu Matematika Volume 1',
             'pg', '', $2, 'IND-1', 'mudah', $3, 'Pembahasan ' || $1, '[]', 'Opsi A', 'Opsi B', 'Opsi C', 'Opsi D', '1')`,
          [id, 'Pertanyaan ' + id, ['A', 'B', 'C', 'D'][i % 4]]
        );
      }
      for (let i = 0; i < 4; i++) {
        const id = `${tag}-is${i}`;
        ids.push(id);
        await query(
          `INSERT INTO bank_soal_kelas6 (id, mapel, mode, status, bab, subbab, sumber, tipe_soal,
             stimulus_id, pertanyaan, indikator_tka, level, kunci, pembahasan, alternatif,
             opsi_a, opsi_b, opsi_c, opsi_d, paket)
           VALUES ($1, 'mtk', 'latihan', 'lolos', 'Bab Uji 1', 'Sub Uji 1', 'Belajar Bersama Temanmu Matematika Volume 1',
             'isian', '', $2, 'IND-1', 'mudah', $3, 'Pembahasan ' || $1, '[]', '', '', '', '', '1')`,
          [id, 'Pertanyaan ' + id, String(20 + i)]
        );
      }
      await query(
        "INSERT INTO daftar_isi_kelas6 (mapel, bab, subbab, urutan) VALUES ('mtk', 'Bab Uji 1', 'Sub Uji 1', 1)"
      );
      await query(
        "INSERT INTO latihan_mode_kelas6 (mapel, mode, sumber_id, bab_daftar) VALUES ('mtk', 'uts-ganjil', 'gakko-vol1', $1::jsonb)",
        [JSON.stringify(['Bab Uji 1'])]
      );
      return ids;
    }

    test('DB K6: getTopik mengembalikan bab + buku + mode', async () => {
      const { username, token } = await seedMurid();
      const tag = 'uji-f1-k6-' + randomBytes(3).toString('hex');
      const ids = await seedBankK6(tag);
      try {
        const res = await latihanK6.latihanK6Handlers['latihan.getTopik']({ action: 'latihan.getTopik', token, mapel: 'mtk' });
        assert.equal(res.ok, true);
        const bab = res.bab.find((b) => b.bab === 'Bab Uji 1');
        assert.ok(bab);
        assert.equal(bab.jumlah, 12);
        assert.equal(bab.sumber_id, 'gakko-vol1');
        assert.equal(bab.subbab[0].subbab, 'Sub Uji 1');
        assert.equal(bab.subbab[0].jumlah, 12);
        const buku = res.buku.find((b) => b.sumber_id === 'gakko-vol1');
        assert.ok(buku);
        const mode = res.mode.find((m) => m.id === 'uts-ganjil');
        assert.ok(mode);
        assert.equal(mode.jumlah, 12);

        const salah = await latihanK6.latihanK6Handlers['latihan.getTopik']({ action: 'latihan.getTopik', token, mapel: 'ipa' });
        assert.equal(salah.ok, false);
        assert.equal(salah.error.code, 'VALIDATION');
      } finally {
        await cleanupAkun(username);
        await cleanupBankK6(ids);
      }
    });

    test('DB K6: getPaket + submit round-trip, kunci hanya setelah submit', async () => {
      const { username, token } = await seedMurid();
      const tag = 'uji-f1-k6-' + randomBytes(3).toString('hex');
      const ids = await seedBankK6(tag);
      // CATATAN: riwayat_jawaban.question_id ber-FK ke bank_soal (K4) — agar
      // INSERT riwayat K6 lolos FK di tes ini, seed baris bank_soal K4 dengan
      // id yang sama. Di produksi id K6 tidak ada di bank_soal: INSERT riwayat
      // K6 akan gagal FK (ditangkap try/catch submit) sehingga rotasi v2 K6
      // tidak belajar — BUTUH KEPUTUSAN (lihat laporan slice 2).
      for (const id of ids) {
        await query(
          "INSERT INTO bank_soal (id, subject_id, topic_id, type, stem, learner_availability) VALUES ($1, 'matematika', 'mtk-bilangan', 'multiple-choice', 'penopang FK tes', 'available')",
          [id]
        );
      }
      try {
        const paket = await latihanK6.latihanK6Handlers['latihan.getPaket']({
          action: 'latihan.getPaket', token, mapel: 'mtk', bab: ['Bab Uji 1'], jumlah: 10,
        });
        assert.equal(paket.ok, true);
        assert.equal(paket.questions.length, 10);
        assert.match(paket.attemptId, /^[0-9a-f]{16}$/);
        assert.equal(paket.jumlahDiminta, 10);
        assert.equal(paket.jumlahDiberi, 10);
        assert.equal(paket.kurang, false);
        const nIsian = paket.questions.filter((q) => q.tipe_soal === 'isian').length;
        assert.ok(nIsian <= 3, 'isian tidak boleh lebih dari 3, dapat ' + nIsian);
        // Paket TIDAK BOLEH memuat kunci/pembahasan.
        for (const q of paket.questions) {
          assert.equal('kunciRaw' in q, false);
          assert.equal('pembahasan' in q, false);
          assert.equal('opsiAsli' in q, false);
          assert.equal('kunci' in q, false);
        }
        // Jawab semua benar: PG via indeks tampil yang memuat opsi kunci.
        const jawaban = {};
        for (const q of paket.questions) {
          if (q.tipe_soal === 'isian') {
            const n = Number(q.id.split('-is')[1]);
            jawaban[q.id] = String(20 + n);
          } else {
            const n = Number(q.id.split('-pg')[1]);
            const hurufKunci = ['A', 'B', 'C', 'D'][n % 4];
            const opsiAsli = ['Opsi A', 'Opsi B', 'Opsi C', 'Opsi D'];
            const teksKunci = opsiAsli['ABCD'.indexOf(hurufKunci)];
            jawaban[q.id] = q.opsi.indexOf(teksKunci);
            assert.ok(jawaban[q.id] >= 0, 'opsi kunci harus ada di opsi tampil');
          }
        }
        const res = await latihanK6.latihanK6Handlers['latihan.submit']({
          action: 'latihan.submit', token, attemptId: paket.attemptId, jawaban,
        });
        assert.equal(res.ok, true);
        assert.equal(res.skor, 100);
        assert.equal(res.benar, 10);
        assert.equal(res.total, 10);
        assert.equal(res.terlambat, false);
        assert.equal(res.perBab.length, 1);
        assert.equal(res.perBab[0].bab, 'Bab Uji 1');
        assert.equal(res.perBab[0].benar, 10);
        for (const h of res.hasil) {
          assert.ok(typeof h.kunci === 'string' && h.kunci.length > 0);
          assert.ok(typeof h.pembahasan === 'string' && h.pembahasan.length > 0);
        }
        // Attempt tercatat selesai; riwayat tercatat per soal (topic_id = bab).
        const att = await query('SELECT skor, selesai_pada FROM percobaan WHERE attempt_id = $1', [paket.attemptId]);
        assert.equal(att.rows.length, 1);
        assert.equal(Number(att.rows[0].skor), 100);
        assert.ok(att.rows[0].selesai_pada);
        const riw = await query('SELECT count(*)::int AS n FROM riwayat_jawaban WHERE username = $1', [username]);
        assert.equal(riw.rows[0].n, 10);

        const ulang = await latihanK6.latihanK6Handlers['latihan.submit']({
          action: 'latihan.submit', token, attemptId: paket.attemptId, jawaban,
        });
        assert.equal(ulang.ok, false);
        assert.equal(ulang.error.code, 'VALIDATION');
        assert.equal(ulang.error.message, 'Paket ini sudah dikumpulkan.');
      } finally {
        await cleanupAkun(username);
        await cleanupBankK6(ids);
        await cleanupBankK4(ids);
      }
    });

    test('DB K6: getPaket validasi jumlah + bab tidak dikenal', async () => {
      const { username, token } = await seedMurid();
      const tag = 'uji-f1-k6-' + randomBytes(3).toString('hex');
      const ids = await seedBankK6(tag);
      try {
        const salahJumlah = await latihanK6.latihanK6Handlers['latihan.getPaket']({
          action: 'latihan.getPaket', token, mapel: 'mtk', bab: ['Bab Uji 1'], jumlah: 5,
        });
        assert.equal(salahJumlah.ok, false);
        assert.equal(salahJumlah.error.code, 'VALIDATION');

        const salahBab = await latihanK6.latihanK6Handlers['latihan.getPaket']({
          action: 'latihan.getPaket', token, mapel: 'mtk', bab: ['Bab Tidak Ada'], jumlah: 10,
        });
        assert.equal(salahBab.ok, false);
        assert.equal(salahBab.error.code, 'VALIDATION');
        assert.match(salahBab.error.message, /Bab tidak dikenal/);

        const tidakAda = await latihanK6.latihanK6Handlers['latihan.submit']({
          action: 'latihan.submit', token, attemptId: '0'.repeat(16), jawaban: {},
        });
        assert.equal(tidakAda.ok, false);
        assert.equal(tidakAda.error.code, 'NOT_FOUND');
      } finally {
        await cleanupAkun(username);
        await cleanupBankK6(ids);
      }
    });
  }
} else {
  test('tes DB dilewati', (t) => {
    t.skip(SKIP_DB_PESAN);
  });
}
