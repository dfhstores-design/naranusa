process.env.NARANUSA_PEPPER = 'PEPPER-UJI';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { query, withTransaction } from '../src/lib/server/db.ts';
import { hashPasswordBaru } from '../src/lib/server/auth.ts';
import { authLogin } from '../src/lib/server/handlers/auth.ts';
import { latihanHandlers } from '../src/lib/server/handlers/latihan.ts';
import { latihanK6Handlers } from '../src/lib/server/handlers/latihan-k6.ts';
import { tkaHandlers } from '../src/lib/server/handlers/tka.ts';
import { langgananHandlers } from '../src/lib/server/handlers/langganan.ts';
import {
  hitungStatus,
  TRIAL_HARI,
  TENGGANG_HARI,
  perluPremiumLatihan,
  fiturBerbayarLatihan,
  butuhPremium,
} from '../src/lib/server/premium.ts';

const DB_SCHEMA = process.env.DB_SCHEMA || 'naranusa_staging';
const SKIP_DB = !process.env.DATABASE_URL || DB_SCHEMA === 'naranusa';

const dbTest = SKIP_DB ? test.skip : test;
const prefix = `uji-gat-${randomBytes(4).toString('hex')}`;
const PASSWORD = 'Uji-Gating-12345!';
const HARI_MS = 24 * 60 * 60 * 1000;

async function cleanDatabase() {
  // Urutan penting: wali_murid (FK ke akun) harus dihapus sebelum akun.
  const tables = ['langganan', 'akses_premium_manual', 'wali_murid', 'audit', 'sesi', 'akun'];
  for (const table of tables) {
    if (table === 'audit') {
      await query(`DELETE FROM ${table} WHERE pelaku LIKE $1`, [`${prefix}%`]);
    } else if (table === 'wali_murid') {
      await query(
        `DELETE FROM ${table} WHERE pemegang LIKE $1 OR murid LIKE $1`,
        [`${prefix}%`],
      );
    } else {
      await query(`DELETE FROM ${table} WHERE username LIKE $1`, [`${prefix}%`]);
    }
  }
}

async function aturSwitch(kunci, nilai, pelaku = 'sistem') {
  await query(
    `INSERT INTO pengaturan (kunci, nilai, diperbarui_oleh, diperbarui_pada)
     VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (kunci) DO UPDATE SET nilai = EXCLUDED.nilai,
       diperbarui_oleh = EXCLUDED.diperbarui_oleh, diperbarui_pada = now()`,
    [kunci, JSON.stringify(nilai), pelaku],
  );
}

async function buatAkun(username, peran = 'murid') {
  // hashPasswordBaru mengembalikan string hash (bukan objek); salt '' untuk bcrypt.
  const password_hash = hashPasswordBaru(PASSWORD);
  await query(
    `INSERT INTO akun (username, nama_tampilan, peran, password_hash, salt, hash_ver)
     VALUES ($1, $2, $3, $4, '', 'bcrypt-10')`,
    [username, `Uji ${username}`, peran, password_hash],
  );

  const login = await authLogin({ username, password: PASSWORD });
  assert.equal(login.ok, true, `login ${username} harus berhasil`);
  return login.token;
}

before(async () => {
  if (!SKIP_DB) {
    await cleanDatabase();
    for (const kunci of ['switch_custom', 'switch_uts', 'switch_uas', 'switch_tka']) {
      await aturSwitch(kunci, true);
    }
  }
});

after(async () => {
  if (!SKIP_DB) {
    await cleanDatabase();
    for (const kunci of ['switch_custom', 'switch_uts', 'switch_uas', 'switch_tka']) {
      await aturSwitch(kunci, false);
    }
  }
});

// =============================================================================
// Unit test hitungStatus
// =============================================================================
test('hitungStatus menutup cabang gratis, trial, aktif, tenggang, habis', () => {
  const now = new Date('2026-12-10T00:00:00Z');

  assert.equal(hitungStatus(null, now), 'gratis');

  assert.equal(
    hitungStatus(
      {
        trial_habis: new Date(now.getTime() + 2 * HARI_MS).toISOString(),
        habis_pada: null,
        trial_used: true,
      },
      now,
    ),
    'trial',
  );

  assert.equal(
    hitungStatus(
      {
        trial_habis: new Date(now.getTime() + 2 * HARI_MS).toISOString(),
        habis_pada: new Date(now.getTime() + 5 * HARI_MS).toISOString(),
        trial_used: true,
      },
      now,
    ),
    'aktif',
  );

  assert.equal(
    hitungStatus(
      {
        trial_habis: null,
        habis_pada: new Date(now.getTime() - 1 * HARI_MS).toISOString(),
        trial_used: false,
      },
      now,
    ),
    'tenggang',
  );

  assert.equal(
    hitungStatus(
      {
        trial_habis: null,
        habis_pada: new Date(now.getTime() - (TENGGANG_HARI * HARI_MS - 60_000)).toISOString(),
        trial_used: false,
      },
      now,
    ),
    'tenggang',
  );

  assert.equal(
    hitungStatus(
      {
        trial_habis: null,
        habis_pada: new Date(now.getTime() - 4 * HARI_MS).toISOString(),
        trial_used: false,
      },
      now,
    ),
    'habis',
  );

  assert.equal(
    hitungStatus(
      {
        trial_habis: new Date(now.getTime() - 5 * HARI_MS).toISOString(),
        habis_pada: null,
        trial_used: true,
      },
      now,
    ),
    'habis',
  );
});

test('perluPremiumLatihan: aturan preset dan campur bab', () => {
  assert.equal(perluPremiumLatihan('uts-ganjil', 1), true);
  assert.equal(perluPremiumLatihan('uas-genap', 3), true);
  assert.equal(perluPremiumLatihan('per-bab', 1), false);
  assert.equal(perluPremiumLatihan('per-bab', 2), true);
  assert.equal(perluPremiumLatihan('perbab', 1), false);
  assert.equal(perluPremiumLatihan('perbab', 2), true);
  assert.equal(perluPremiumLatihan('', 1), false);
  assert.equal(perluPremiumLatihan('', 2), true);
});

test('fiturBerbayarLatihan: memetakan mode ke fitur', () => {
  assert.equal(fiturBerbayarLatihan('uts-ganjil', 1), 'uts');
  assert.equal(fiturBerbayarLatihan('uas-genap', 3), 'uas');
  assert.equal(fiturBerbayarLatihan('perbab', 2), 'custom');
  assert.equal(fiturBerbayarLatihan('', 1), null);
  assert.equal(fiturBerbayarLatihan('per-bab', 1), null);
  assert.equal(fiturBerbayarLatihan('ph-1', 1), 'custom');
});

// =============================================================================
// DB tests
// =============================================================================
dbTest('fitur gratis tidak dicegat gating', async () => {
  const murid = `${prefix}-gratis`;
  const token = await buatAkun(murid, 'murid');

  const topikRes = await latihanHandlers['latihan.getTopikK4']({ token });
  assert.notEqual(topikRes.error?.code, 'PREMIUM_REQUIRED');

  const statusRes = await langgananHandlers['langganan.status']({ token });
  assert.equal(statusRes.ok, true);
  assert.equal(statusRes.langganan.length, 6);
  assert.equal(statusRes.langganan[0].jenjang, 'K1');
  assert.equal(statusRes.langganan[5].jenjang, 'K6');
});

dbTest('fitur berbayar terkunci bila trial sudah terpakai dan tidak ada langganan', async () => {
  const murid = `${prefix}-terkunci`;
  const token = await buatAkun(murid, 'murid');

  await query(
    `INSERT INTO langganan (username, jenjang, status, tka, trial_used, trial_habis, sumber)
     VALUES ($1, 'K4', 'habis', false, true, now() - interval '1 day', 'trial')`,
    [murid],
  );

  // Trial K6 juga sudah terpakai, supaya TKA (fitur K6) ikut terkunci.
  // Trial itu per jenjang: trial K4 yang habis tidak memblokir trial K6.
  await query(
    `INSERT INTO langganan (username, jenjang, status, tka, trial_used, trial_habis, sumber)
     VALUES ($1, 'K6', 'habis', false, true, now() - interval '1 day', 'trial')`,
    [murid],
  );

  const res = await latihanHandlers['latihan.getPaketK4']({
    token,
    subjectId: 'matematika',
    jumlah: 10,
    topicIds: ['mtk-bilangan'],
    mode: 'uts-ganjil',
  });

  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'PREMIUM_REQUIRED');

  const tkaRes = await tkaHandlers['tka.getPackage']({ token });
  assert.equal(tkaRes.ok, false);
  assert.equal(tkaRes.error.code, 'PREMIUM_REQUIRED');
});

dbTest('trial auto-start satu kali', async () => {
  const murid = `${prefix}-trial`;
  const token = await buatAkun(murid, 'murid');

  const res1 = await latihanHandlers['latihan.getPaketK4']({
    token,
    subjectId: 'matematika',
    jumlah: 10,
    topicIds: ['mtk-bilangan'],
    mode: 'uts-ganjil',
  });
  assert.notEqual(res1.error?.code, 'PREMIUM_REQUIRED');

  const row1 = await query(
    `SELECT trial_used, trial_habis, sumber
       FROM langganan
      WHERE username = $1 AND jenjang = 'K4'`,
    [murid],
  );
  assert.equal(row1.rowCount, 1);
  assert.equal(row1.rows[0].trial_used, true);
  assert.equal(row1.rows[0].sumber, 'trial');

  const trialHabis = new Date(row1.rows[0].trial_habis).getTime();
  const expected = Date.now() + TRIAL_HARI * HARI_MS;
  assert.ok(Math.abs(trialHabis - expected) < 60_000, 'trial_habis sekitar now+7 hari');

  const audit1 = await query(
    `SELECT aksi FROM audit WHERE pelaku = $1 AND aksi = 'trial_mulai'`,
    [murid],
  );
  assert.equal(audit1.rowCount, 1);

  const res2 = await latihanHandlers['latihan.getPaketK4']({
    token,
    subjectId: 'matematika',
    jumlah: 10,
    topicIds: ['mtk-bilangan'],
    mode: 'uts-ganjil',
  });
  assert.notEqual(res2.error?.code, 'PREMIUM_REQUIRED');

  const audit2 = await query(
    `SELECT aksi FROM audit WHERE pelaku = $1 AND aksi = 'trial_mulai'`,
    [murid],
  );
  assert.equal(audit2.rowCount, 1);
});

dbTest('trial habis tidak dimulai ulang', async () => {
  const murid = `${prefix}-trial-habis`;
  const token = await buatAkun(murid, 'murid');

  await query(
    `INSERT INTO langganan (username, jenjang, status, tka, trial_used, trial_habis, sumber)
     VALUES ($1, 'K4', 'habis', false, true, now() - interval '2 days', 'trial')`,
    [murid],
  );

  const res = await latihanHandlers['latihan.getPaketK4']({
    token,
    subjectId: 'matematika',
    jumlah: 10,
    topicIds: ['mtk-bilangan'],
    mode: 'uas-genap',
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'PREMIUM_REQUIRED');

  const row = await query(
    `SELECT count(*) FROM langganan WHERE username = $1 AND jenjang = 'K4'`,
    [murid],
  );
  assert.equal(Number(row.rows[0].count), 1);
});

dbTest('tenggang 3 hari masih memberi akses penuh + peringatan', async () => {
  const murid = `${prefix}-tenggang`;
  const token = await buatAkun(murid, 'murid');

  await query(
    `INSERT INTO langganan (username, jenjang, status, tka, trial_used, habis_pada, sumber)
     VALUES ($1, 'K4', 'aktif', false, false, now() - interval '1 day', 'bayar')`,
    [murid],
  );

  const res = await latihanHandlers['latihan.getPaketK4']({
    token,
    subjectId: 'matematika',
    jumlah: 10,
    topicIds: ['mtk-bilangan'],
    mode: 'uts-ganjil',
  });
  assert.notEqual(res.error?.code, 'PREMIUM_REQUIRED');

  const statusRes = await langgananHandlers['langganan.status']({ token });
  const k4 = statusRes.langganan.find((x) => x.jenjang === 'K4');
  assert.equal(k4.status, 'tenggang');
  assert.equal(k4.dalam_tenggang, true);
  assert.ok(k4.peringatan.includes('3 hari tenggang'));
});

dbTest('flag manual membuka dan cabut manual mengunci kembali', async () => {
  const murid = `${prefix}-manual`;
  const admin = `${prefix}-admin`;
  const tokenMurid = await buatAkun(murid, 'murid');
  const tokenAdmin = await buatAkun(admin, 'pemilik_admin');

  // Trial sudah terpakai + habis, supaya cabut manual benar-benar mengunci.
  // Tanpa ini, trial auto-start akan membuka akses setelah flag dicabut.
  await query(
    `INSERT INTO langganan (username, jenjang, status, tka, trial_used, trial_habis, sumber)
     VALUES ($1, 'K4', 'habis', false, true, now() - interval '2 days', 'trial')`,
    [murid],
  );

  const beri = await langgananHandlers['admin.langganan.beriManual']({
    token: tokenAdmin,
    username: murid,
    jenjang: 'K4',
    alasan: 'uji flag manual',
  });
  assert.equal(beri.ok, true);

  const resBuka = await latihanHandlers['latihan.getPaketK4']({
    token: tokenMurid,
    subjectId: 'matematika',
    jumlah: 10,
    topicIds: ['mtk-bilangan'],
    mode: 'uts-ganjil',
  });
  assert.notEqual(resBuka.error?.code, 'PREMIUM_REQUIRED');

  const cabut = await langgananHandlers['admin.langganan.cabutManual']({
    token: tokenAdmin,
    username: murid,
    jenjang: 'K4',
  });
  assert.equal(cabut.ok, true);
  assert.equal(cabut.aktif, false);

  const resKunci = await latihanHandlers['latihan.getPaketK4']({
    token: tokenMurid,
    subjectId: 'matematika',
    jumlah: 10,
    topicIds: ['mtk-bilangan'],
    mode: 'uts-ganjil',
  });
  assert.equal(resKunci.ok, false);
  assert.equal(resKunci.error.code, 'PREMIUM_REQUIRED');
});

dbTest('TKA butuh flag TKA; upgrade TKA tidak mengubah masa aktif', async () => {
  const murid = `${prefix}-tka`;
  const admin = `${prefix}-admin-tka`;
  const tokenMurid = await buatAkun(murid, 'murid');
  const tokenAdmin = await buatAkun(admin, 'pemilik_admin');

  const aktif = await langgananHandlers['admin.langganan.aktifkan']({
    token: tokenAdmin,
    username: murid,
    jenjang: 'K6',
    paket: 'standar',
    durasi_hari: 30,
  });
  assert.equal(aktif.ok, true);
  assert.equal(aktif.tka, false);

  const paketK6 = await latihanK6Handlers['latihan.getPaket']({
    token: tokenMurid,
    mode: 'per-bab',
    bab: ['Bab Uji'],
  });
  assert.notEqual(paketK6.error?.code, 'PREMIUM_REQUIRED');

  const tkaTolak = await tkaHandlers['tka.getPackage']({ token: tokenMurid });
  assert.equal(tkaTolak.ok, false);
  assert.equal(tkaTolak.error.code, 'PREMIUM_REQUIRED');

  const upgrade = await langgananHandlers['admin.langganan.aktifkan']({
    token: tokenAdmin,
    username: murid,
    jenjang: 'K6',
    paket: 'k6_tka',
    durasi_hari: 30,
    upgrade: true,
  });
  assert.equal(upgrade.ok, true);
  assert.equal(upgrade.tka, true);
  assert.equal(upgrade.habis_pada, aktif.habis_pada);

  const tkaBuka = await tkaHandlers['tka.getPackage']({ token: tokenMurid });
  assert.notEqual(tkaBuka.error?.code, 'PREMIUM_REQUIRED');
});

dbTest('paket 90 hari menghasilkan habis_pada sekitar 90 hari', async () => {
  const murid = `${prefix}-90`;
  const admin = `${prefix}-admin-90`;
  const tokenAdmin = await buatAkun(admin, 'pemilik_admin');
  await buatAkun(murid, 'murid');

  const res = await langgananHandlers['admin.langganan.aktifkan']({
    token: tokenAdmin,
    username: murid,
    jenjang: 'K4',
    paket: 'standar',
    durasi_hari: 90,
  });
  assert.equal(res.ok, true);

  const row = await query(
    `SELECT mulai_pada, habis_pada
       FROM langganan
      WHERE username = $1 AND jenjang = 'K4'`,
    [murid],
  );
  const mulai = new Date(row.rows[0].mulai_pada).getTime();
  const habis = new Date(row.rows[0].habis_pada).getTime();
  const selisihHari = Math.round((habis - mulai) / HARI_MS);
  assert.equal(selisihHari, 90);
});

dbTest('langganan.status memeriksa kepemilikan murid/orang_tua/guru/admin', async () => {
  const murid = `${prefix}-status`;
  const ortu = `${prefix}-ortu`;
  const ortuLain = `${prefix}-ortu-lain`;
  const guru = `${prefix}-guru`;

  const tokenMurid = await buatAkun(murid, 'murid');
  const tokenOrtu = await buatAkun(ortu, 'orang_tua');
  const tokenOrtuLain = await buatAkun(ortuLain, 'orang_tua');
  const tokenGuru = await buatAkun(guru, 'guru');

  await query(
    `INSERT INTO wali_murid (pemegang, murid, peran_pemegang, dibuat_oleh)
     VALUES ($1, $2, 'orang_tua', $1)`,
    [ortu, murid],
  );

  const statusMurid = await langgananHandlers['langganan.status']({
    token: tokenMurid,
    username: murid,
  });
  assert.equal(statusMurid.ok, true);
  assert.equal(statusMurid.username, murid);

  const statusOrtu = await langgananHandlers['langganan.status']({
    token: tokenOrtu,
    target: murid,
  });
  assert.equal(statusOrtu.ok, true);
  assert.equal(statusOrtu.username, murid);

  const statusOrtuLain = await langgananHandlers['langganan.status']({
    token: tokenOrtuLain,
    target: murid,
  });
  assert.equal(statusOrtuLain.ok, false);
  assert.equal(statusOrtuLain.error.code, 'FORBIDDEN');

  const statusGuru = await langgananHandlers['langganan.status']({
    token: tokenGuru,
    target: murid,
  });
  assert.equal(statusGuru.ok, false);
  assert.equal(statusGuru.error.code, 'FORBIDDEN');
});

dbTest('audit aktivasi, beri manual, dan cabut manual tertulis', async () => {
  const murid = `${prefix}-audit`;
  const admin = `${prefix}-admin-audit`;
  const tokenAdmin = await buatAkun(admin, 'pemilik_admin');
  await buatAkun(murid, 'murid');

  await langgananHandlers['admin.langganan.aktifkan']({
    token: tokenAdmin,
    username: murid,
    jenjang: 'K4',
    paket: 'standar',
    durasi_hari: 30,
  });

  await langgananHandlers['admin.langganan.beriManual']({
    token: tokenAdmin,
    username: murid,
    jenjang: 'K4',
    alasan: 'uji audit',
  });

  await langgananHandlers['admin.langganan.cabutManual']({
    token: tokenAdmin,
    username: murid,
    jenjang: 'K4',
  });

  const auditRes = await query(
    `SELECT aksi
       FROM audit
      WHERE pelaku = $1
        AND aksi IN ('langganan_diaktifkan', 'premium_manual_diberi', 'premium_manual_dicabut')
      ORDER BY waktu ASC`,
    [admin],
  );

  const aksi = auditRes.rows.map((r) => r.aksi);
  assert.ok(aksi.includes('langganan_diaktifkan'));
  assert.ok(aksi.includes('premium_manual_diberi'));
  assert.ok(aksi.includes('premium_manual_dicabut'));
});

dbTest('jalur gratis satu topik tidak membuat baris langganan', async () => {
  const murid = `${prefix}-gratis-1topik`;
  const token = await buatAkun(murid, 'murid');

  const res = await latihanHandlers['latihan.getPaketK4']({
    token,
    subjectId: 'matematika',
    jumlah: 10,
    topicIds: ['mtk-bilangan'],
    mode: '',
  });
  assert.notEqual(res.error?.code, 'PREMIUM_REQUIRED');

  const row = await query(
    `SELECT count(*) FROM langganan WHERE username = $1 AND jenjang = 'K4'`,
    [murid],
  );
  assert.equal(Number(row.rows[0].count), 0);
});

dbTest('switch mati: fitur berbayar gratis dan trial tidak terbakar', async () => {
  const murid = `${prefix}-switch-mati`;
  await buatAkun(murid, 'murid');

  await aturSwitch('switch_custom', false);
  try {
    const hasil = await withTransaction((client) =>
      butuhPremium(client, murid, 'K4', { fitur: 'custom' }),
    );
    assert.equal(hasil.boleh, true);
    assert.equal(hasil.trial_dimulai, false);

    const row = await query(
      `SELECT count(*) FROM langganan WHERE username = $1 AND jenjang = 'K4'`,
      [murid],
    );
    assert.equal(Number(row.rows[0].count), 0);
  } finally {
    await aturSwitch('switch_custom', true);
  }
});

dbTest('admin.pengaturan.ubah menolak kunci di luar whitelist', async () => {
  const admin = `${prefix}-admin-pengaturan`;
  const token = await buatAkun(admin, 'pemilik_admin');

  const resKunci = await langgananHandlers['admin.pengaturan.ubah']({
    token,
    kunci: 'harga_custom',
    nilai: true,
  });
  assert.equal(resKunci.ok, false);
  assert.equal(resKunci.error?.code, 'VALIDATION');

  const resNilai = await langgananHandlers['admin.pengaturan.ubah']({
    token,
    kunci: 'switch_custom',
    nilai: 'true',
  });
  assert.equal(resNilai.ok, false);
  assert.equal(resNilai.error?.code, 'VALIDATION');
});

test('kunci jenjang: akun berjenjang hanya membuka jenjangnya, NULL bebas', async () => {
  const { jenjangTerbuka } = await import('../src/lib/server/premium.ts');
  assert.equal(jenjangTerbuka('K6', 'K6'), true);
  assert.equal(jenjangTerbuka('K6', 'K4'), false);
  assert.equal(jenjangTerbuka('K4', 'K6'), false);
  assert.equal(jenjangTerbuka(null, 'K4'), true);
  assert.equal(jenjangTerbuka(null, 'K6'), true);
  assert.equal(jenjangTerbuka(undefined, 'K6'), true);
  // Kontrol pemilik: daftar terbuka mengalahkan jenjang utama.
  assert.equal(jenjangTerbuka('K4', 'K6', ['K4', 'K6']), true);
  assert.equal(jenjangTerbuka('K4', 'K5', ['K4', 'K6']), false);
  assert.equal(jenjangTerbuka(null, 'K1', ['K1', 'K2', 'K3', 'K4', 'K5', 'K6']), true);
});
