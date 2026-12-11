process.env.NARANUSA_PEPPER = 'PEPPER-UJI';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { query } from '../src/lib/server/db.ts';
import {
  TIPE_KOMUNITAS,
  STATUS_PENGAJUAN_KOMUNITAS,
  JENJANG_SET_DEMO,
  MODE_SET_DEMO,
  STATUS_LANGGANAN_INSTITUSI,
  KOMUNITAS_YAYASAN_LIBERKAMU,
} from '../src/lib/server/data/fase2-model.ts';

const DB_SCHEMA = process.env.DB_SCHEMA || 'naranusa_staging';
const SKIP_DB = !process.env.DATABASE_URL || DB_SCHEMA === 'naranusa';
const dbTest = SKIP_DB ? test.skip : test;
const prefix = `uji-f2m-${randomBytes(4).toString('hex')}`;

const accountPattern = `${prefix}-%`;
const communityPattern = `${prefix}-komunitas-%`;

async function insertAkun(username, peran) {
  await query(
    `INSERT INTO ${DB_SCHEMA}.akun (username, nama_tampilan, peran, password_hash, salt, hash_ver) VALUES ($1,$2,$3,'uji-hash','','bcrypt-10')`,
    [username, username, peran],
  );
}

async function cleanDatabase() {
  if (SKIP_DB) return;

  // Hapus baris anak terlebih dahulu, lalu orang tua.
  await query(
    `DELETE FROM ${DB_SCHEMA}.pengajuan_komunitas WHERE pemegang LIKE $1 OR komunitas_id LIKE $2`,
    [accountPattern, communityPattern],
  );
  await query(
    `DELETE FROM ${DB_SCHEMA}.guru_komunitas WHERE komunitas_id LIKE $1 OR guru LIKE $2 OR ditautkan_oleh LIKE $2`,
    [communityPattern, accountPattern],
  );
  await query(
    `DELETE FROM ${DB_SCHEMA}.anggota_komunitas WHERE komunitas_id LIKE $1 OR pemegang LIKE $2 OR diberikan_oleh LIKE $2 OR dicabut_oleh LIKE $2`,
    [communityPattern, accountPattern],
  );
  await query(
    `DELETE FROM ${DB_SCHEMA}.catatan_persetujuan WHERE pemegang LIKE $1 OR murid LIKE $1`,
    [accountPattern],
  );
  await query(
    `DELETE FROM ${DB_SCHEMA}.set_demo WHERE soal_id_terpilih LIKE $1`,
    [accountPattern],
  );
  await query(
    `DELETE FROM ${DB_SCHEMA}.langganan_institusi WHERE komunitas_id LIKE $1`,
    [communityPattern],
  );
  await query(`DELETE FROM ${DB_SCHEMA}.komunitas WHERE id LIKE $1`, [communityPattern]);
  await query(`DELETE FROM ${DB_SCHEMA}.akun WHERE username LIKE $1`, [accountPattern]);
}

before(async () => {
  if (!SKIP_DB) await cleanDatabase();
});

after(async () => {
  if (!SKIP_DB) await cleanDatabase();
});

// 1) Tes non-DB: konstanta CHECK
test('konstanta CHECK dan seed komunitas sesuai migrasi', () => {
  assert.deepEqual(TIPE_KOMUNITAS, ['yayasan', 'sekolah', 'komunitas']);
  assert.deepEqual(STATUS_PENGAJUAN_KOMUNITAS, ['menunggu', 'disetujui', 'ditolak', 'dicabut']);
  assert.deepEqual(JENJANG_SET_DEMO, ['K4', 'K6']);
  assert.deepEqual(MODE_SET_DEMO, ['mapel', 'uts', 'uas', 'tka']);
  assert.deepEqual(STATUS_LANGGANAN_INSTITUSI, ['aktif', 'habis']);
  assert.equal(KOMUNITAS_YAYASAN_LIBERKAMU, 'yayasan-liberkamu');
});

// 2) information_schema: tabel & kolom
const expectedColumns = {
  catatan_persetujuan: {
    id: { nullable: false, data_type: 'bigint' },
    pemegang: { nullable: false, data_type: 'text' },
    murid: { nullable: false, data_type: 'text' },
    versi_kebijakan: { nullable: true, data_type: 'text' },
    tujuan: { nullable: true, data_type: 'jsonb' },
    disetujui_pada: { nullable: false, data_type: 'timestamp with time zone' },
    ditarik_pada: { nullable: true, data_type: 'timestamp with time zone' },
  },
  komunitas: {
    id: { nullable: false, data_type: 'text' },
    nama: { nullable: false, data_type: 'text' },
    tipe: { nullable: false, data_type: 'text' },
    kontak: { nullable: true, data_type: 'text' },
    dibuat_pada: { nullable: false, data_type: 'timestamp with time zone' },
  },
  anggota_komunitas: {
    komunitas_id: { nullable: false, data_type: 'text' },
    pemegang: { nullable: false, data_type: 'text' },
    diberikan_oleh: { nullable: false, data_type: 'text' },
    diberikan_pada: { nullable: false, data_type: 'timestamp with time zone' },
    dicabut_oleh: { nullable: true, data_type: 'text' },
    dicabut_pada: { nullable: true, data_type: 'timestamp with time zone' },
    aktif: { nullable: false, data_type: 'boolean' },
  },
  pengajuan_komunitas: {
    id: { nullable: false, data_type: 'bigint' },
    pemegang: { nullable: false, data_type: 'text' },
    komunitas_id: { nullable: false, data_type: 'text' },
    status: { nullable: false, data_type: 'text' },
    diajukan_pada: { nullable: false, data_type: 'timestamp with time zone' },
    diputuskan_oleh: { nullable: true, data_type: 'text' },
    diputuskan_pada: { nullable: true, data_type: 'timestamp with time zone' },
    catatan: { nullable: true, data_type: 'text' },
  },
  guru_komunitas: {
    komunitas_id: { nullable: false, data_type: 'text' },
    guru: { nullable: false, data_type: 'text' },
    ditautkan_oleh: { nullable: false, data_type: 'text' },
    ditautkan_pada: { nullable: false, data_type: 'timestamp with time zone' },
    dilepas_pada: { nullable: true, data_type: 'timestamp with time zone' },
  },
  set_demo: {
    id: { nullable: false, data_type: 'bigint' },
    jenjang: { nullable: false, data_type: 'text' },
    mode: { nullable: false, data_type: 'text' },
    mapel: { nullable: true, data_type: 'text' },
    snapshot: { nullable: false, data_type: 'jsonb' },
    soal_id_terpilih: { nullable: true, data_type: 'text' },
    urutan: { nullable: false, data_type: 'integer' },
    dibuat_pada: { nullable: false, data_type: 'timestamp with time zone' },
  },
  langganan_institusi: {
    id: { nullable: false, data_type: 'bigint' },
    komunitas_id: { nullable: false, data_type: 'text' },
    tipe: { nullable: true, data_type: 'text' },
    status: { nullable: false, data_type: 'text' },
    mulai_pada: { nullable: true, data_type: 'timestamp with time zone' },
    habis_pada: { nullable: true, data_type: 'timestamp with time zone' },
    dibuat_pada: { nullable: false, data_type: 'timestamp with time zone' },
    diperbarui_pada: { nullable: false, data_type: 'timestamp with time zone' },
  },
};

dbTest('tabel dan kolom fase 2 sesuai informasi skema', async () => {
  const tablesRes = await query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = $1
       AND table_name IN ('catatan_persetujuan','komunitas','anggota_komunitas',
                          'pengajuan_komunitas','guru_komunitas','set_demo','langganan_institusi')`,
    [DB_SCHEMA],
  );
  const tableNames = tablesRes.rows.map((r) => r.table_name);
  assert.equal(tableNames.length, 7, 'ketujuh tabel ada');
  for (const t of Object.keys(expectedColumns)) {
    assert.ok(tableNames.includes(t), `${t} ada di information_schema.tables`);
  }

  for (const [tableName, cols] of Object.entries(expectedColumns)) {
    const colRes = await query(
      `SELECT column_name, is_nullable, data_type
       FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2`,
      [DB_SCHEMA, tableName],
    );
    const actualCols = new Map(colRes.rows.map((r) => [r.column_name, r]));
    assert.equal(actualCols.size, Object.keys(cols).length, `${tableName} jumlah kolom`);
    for (const [colName, spec] of Object.entries(cols)) {
      assert.ok(actualCols.has(colName), `${tableName}.${colName} ada`);
      const actual = actualCols.get(colName);
      assert.equal(actual.is_nullable, spec.nullable ? 'YES' : 'NO', `${tableName}.${colName} nullable`);
      assert.equal(actual.data_type, spec.data_type, `${tableName}.${colName} data_type`);
    }
  }
});

// 3) Primary key
const expectedPKs = {
  catatan_persetujuan: ['id'],
  komunitas: ['id'],
  anggota_komunitas: ['komunitas_id', 'pemegang'],
  pengajuan_komunitas: ['id'],
  guru_komunitas: ['komunitas_id', 'guru'],
  set_demo: ['id'],
  langganan_institusi: ['id'],
};

dbTest('primary key tabel fase 2 sesuai migrasi', async () => {
  const pkRes = await query(
    `SELECT tc.table_name, kcu.column_name
     FROM information_schema.table_constraints tc
     JOIN information_schema.key_column_usage kcu
       ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
     WHERE tc.table_schema = $1 AND tc.constraint_type = 'PRIMARY KEY'
       AND tc.table_name IN ('catatan_persetujuan','komunitas','anggota_komunitas',
                             'pengajuan_komunitas','guru_komunitas','set_demo','langganan_institusi')
     ORDER BY tc.table_name, kcu.ordinal_position`,
    [DB_SCHEMA],
  );

  const actualPKs = {};
  for (const row of pkRes.rows) {
    if (!actualPKs[row.table_name]) actualPKs[row.table_name] = [];
    actualPKs[row.table_name].push(row.column_name);
  }

  for (const [table, cols] of Object.entries(expectedPKs)) {
    assert.deepEqual(actualPKs[table], cols, `PK ${table} sesuai`);
  }
});

// 4) CHECK constraints
function assertCheckContains(defsByTable, table, substrings) {
  const defs = defsByTable[table] || [];
  assert.ok(defs.length > 0, `${table} punya check constraint`);
  const found = defs.some((def) => substrings.every((s) => def.includes(s)));
  assert.ok(found, `${table} check constraint mengandung ${substrings.join(', ')}`);
}

dbTest('CHECK constraints fase 2 sesuai nilai yang diizinkan', async () => {
  const checkRes = await query(
    `SELECT cl.relname AS table_name, pg_get_constraintdef(c.oid) AS definition
     FROM pg_constraint c
     JOIN pg_class cl ON cl.oid = c.conrelid
     JOIN pg_namespace n ON n.oid = cl.relnamespace
     WHERE n.nspname = $1 AND c.contype = 'c'
       AND cl.relname IN ('set_demo','pengajuan_komunitas','langganan_institusi','komunitas')`,
    [DB_SCHEMA],
  );

  const defsByTable = {};
  for (const row of checkRes.rows) {
    if (!defsByTable[row.table_name]) defsByTable[row.table_name] = [];
    defsByTable[row.table_name].push(row.definition);
  }

  assertCheckContains(defsByTable, 'set_demo', ["'K4'", "'K6'"]);
  assertCheckContains(defsByTable, 'set_demo', ["'mapel'", "'uts'", "'uas'", "'tka'"]);
  assertCheckContains(defsByTable, 'pengajuan_komunitas', [
    "'menunggu'",
    "'disetujui'",
    "'ditolak'",
    "'dicabut'",
  ]);
  assertCheckContains(defsByTable, 'langganan_institusi', ["'aktif'", "'habis'"]);
  assertCheckContains(defsByTable, 'komunitas', ["'yayasan'", "'sekolah'", "'komunitas'"]);
});

// 5) Seed komunitas
dbTest('seed komunitas yayasan-liberkamu tersedia', async () => {
  const res = await query(
    `SELECT id, nama, tipe FROM ${DB_SCHEMA}.komunitas WHERE id = $1`,
    [KOMUNITAS_YAYASAN_LIBERKAMU],
  );
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].nama, 'Yayasan LiberKamu');
  assert.equal(res.rows[0].tipe, 'yayasan');
});

// 6) Tabel langganan existing (§4.1)
dbTest('langganan memiliki field §4.1 dan CHECK sumber mengandung komunitas & pilot', async () => {
  const expectedFields = [
    'jenjang',
    'tka',
    'trial_used',
    'trial_mulai',
    'trial_habis',
    'diaktivasi_oleh',
    'diaktivasi_pada',
    'sumber',
  ];

  const colsRes = await query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = $1 AND table_name = 'langganan'`,
    [DB_SCHEMA],
  );
  const colNames = colsRes.rows.map((r) => r.column_name);
  for (const f of expectedFields) {
    assert.ok(colNames.includes(f), `langganan punya kolom ${f}`);
  }

  const checkRes = await query(
    `SELECT pg_get_constraintdef(c.oid) AS definition
     FROM pg_constraint c
     JOIN pg_class cl ON cl.oid = c.conrelid
     JOIN pg_namespace n ON n.oid = cl.relnamespace
     WHERE n.nspname = $1 AND c.contype = 'c' AND cl.relname = 'langganan'`,
    [DB_SCHEMA],
  );
  const defs = checkRes.rows.map((r) => r.definition);
  const sumberDef = defs.find((d) => d.includes('sumber'));
  assert.ok(sumberDef, 'ada CHECK untuk sumber');
  assert.ok(sumberDef.includes('komunitas'), 'sumber CHECK mengandung komunitas');
  assert.ok(sumberDef.includes('pilot'), 'sumber CHECK mengandung pilot');
});

// 7) Invariant pengajuan: unique menunggu per pasangan
dbTest('invariant pengajuan_komunitas: dua menunggu untuk pasangan sama ditolak', async () => {
  const username = `${prefix}-pemegang-pengajuan`;
  const komunitasId = `${prefix}-komunitas-pengajuan`;
  await insertAkun(username, 'orang_tua');
  await query(
    `INSERT INTO ${DB_SCHEMA}.komunitas (id, nama, tipe) VALUES ($1,$2,'komunitas')`,
    [komunitasId, 'Komunitas Uji'],
  );

  // Pengajuan pertama 'menunggu' berhasil
  await query(
    `INSERT INTO ${DB_SCHEMA}.pengajuan_komunitas (pemegang, komunitas_id, status) VALUES ($1,$2,'menunggu')`,
    [username, komunitasId],
  );

  // Pengajuan kedua 'menunggu' untuk pasangan sama ditolak (23505)
  await assert.rejects(
    query(
      `INSERT INTO ${DB_SCHEMA}.pengajuan_komunitas (pemegang, komunitas_id, status) VALUES ($1,$2,'menunggu')`,
      [username, komunitasId],
    ),
    (err) => err.code === '23505',
  );

  // Ubah status pertama menjadi disetujui
  await query(
    `UPDATE ${DB_SCHEMA}.pengajuan_komunitas SET status = 'disetujui' WHERE pemegang = $1 AND komunitas_id = $2`,
    [username, komunitasId],
  );

  // Sekarang pengajuan 'menunggu' kedua harus berhasil
  await query(
    `INSERT INTO ${DB_SCHEMA}.pengajuan_komunitas (pemegang, komunitas_id, status) VALUES ($1,$2,'menunggu')`,
    [username, komunitasId],
  );

  const countRes = await query(
    `SELECT COUNT(*)::int AS count FROM ${DB_SCHEMA}.pengajuan_komunitas
     WHERE pemegang = $1 AND komunitas_id = $2`,
    [username, komunitasId],
  );
  assert.equal(countRes.rows[0].count, 2);
});

// 8) Invariant set_demo: unique NULLS NOT DISTINCT + snapshot JSONB
dbTest('invariant set_demo: unique (jenjang, mode, mapel, urutan) & snapshot JSONB', async () => {
  const snapshot = { soal: 'uji-snapshot', nilai: 42 };
  const snapshotStr = JSON.stringify(snapshot);
  const soalId = `${prefix}-soal-demo`;

  // Baris pertama
  await query(
    `INSERT INTO ${DB_SCHEMA}.set_demo (jenjang, mode, mapel, snapshot, soal_id_terpilih, urutan)
     VALUES ('K4','uts',NULL,$1::jsonb,$2,1)`,
    [snapshotStr, soalId],
  );

  // Duplikat dengan mapel NULL dan urutan sama harus ditolak
  await assert.rejects(
    query(
      `INSERT INTO ${DB_SCHEMA}.set_demo (jenjang, mode, mapel, snapshot, soal_id_terpilih, urutan)
       VALUES ('K4','uts',NULL,$1::jsonb,$2,1)`,
      [snapshotStr, soalId],
    ),
    (err) => err.code === '23505',
  );

  // Snapshot tersimpan dan terbaca apa adanya (node-postgres parse JSONB -> object)
  const readRes = await query(
    `SELECT snapshot FROM ${DB_SCHEMA}.set_demo WHERE soal_id_terpilih = $1`,
    [soalId],
  );
  assert.equal(readRes.rows.length, 1);
  assert.deepEqual(readRes.rows[0].snapshot, snapshot);
});

// 9) FK: referensi tidak ada ditolak
dbTest('FK fase 2 menolak referensi tidak ada (23503)', async () => {
  // pengajuan_komunitas.pemegang tidak valid
  await assert.rejects(
    query(
      `INSERT INTO ${DB_SCHEMA}.pengajuan_komunitas (pemegang, komunitas_id, status)
       VALUES ($1,$2,'menunggu')`,
      ['nonexistent-user', KOMUNITAS_YAYASAN_LIBERKAMU],
    ),
    (err) => err.code === '23503',
  );

  // guru_komunitas.guru tidak valid, tapi ditautkan_oleh valid
  const adminUsername = `${prefix}-admin-guru`;
  await insertAkun(adminUsername, 'guru');
  await assert.rejects(
    query(
      `INSERT INTO ${DB_SCHEMA}.guru_komunitas (komunitas_id, guru, ditautkan_oleh)
       VALUES ($1,$2,$3)`,
      [KOMUNITAS_YAYASAN_LIBERKAMU, 'nonexistent-guru', adminUsername],
    ),
    (err) => err.code === '23503',
  );

  // langganan_institusi.komunitas_id tidak valid
  await assert.rejects(
    query(
      `INSERT INTO ${DB_SCHEMA}.langganan_institusi (komunitas_id, status)
       VALUES ($1,'aktif')`,
      ['nonexistent-komunitas'],
    ),
    (err) => err.code === '23503',
  );
});
