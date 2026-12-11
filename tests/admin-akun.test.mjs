process.env.NARANUSA_PEPPER = 'PEPPER-UJI';
if (!process.env.DB_SCHEMA) process.env.DB_SCHEMA = 'naranusa_staging';

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../src/lib/server/db.ts';
import { hashPasswordBaru } from '../src/lib/server/auth.ts';
import { authLogin } from '../src/lib/server/handlers/auth.ts';
import { adminAkunHandlers } from '../src/lib/server/handlers/admin-akun.ts';

const productionSchema = process.env.DB_SCHEMA === 'naranusa';
const SKIP_DB = !process.env.DATABASE_URL || productionSchema;
const dbTest = SKIP_DB ? test.skip : test;

const RUN_ID = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const PREFIX = 'uak-' + RUN_ID.slice(-8);
const CREATE_PREFIX = 'uak' + RUN_ID.slice(0, 8);

const users = {};

async function seedUser(username, peran) {
  const password = peran === 'murid' ? 'K7m2pQ' : 'K7m2pQ9x';
  const hash = await hashPasswordBaru(password);

  await query(
    `INSERT INTO akun (username, peran, password_hash, salt, gagal_beruntun, terkunci_sampai, dibuat_pada)
     VALUES ($1, $2, $3, '', 0, NULL, NOW())`,
    [username, peran, hash]
  );

  const login = await authLogin({ username, password });
  assert.equal(login.ok, true);
  return { username, password, token: login.token };
}

before(async () => {
  if (SKIP_DB) return;

  const seedRoles = {
    admin: 'pemilik_admin',
    guru: 'guru',
    ortu: 'orang_tua',
    murid1: 'murid',
    murid2: 'murid',
  };

  for (const [key, peran] of Object.entries(seedRoles)) {
    users[key] = await seedUser(`${PREFIX}-${key}`, peran);
  }
});

after(async () => {
  if (SKIP_DB) return;

  const like1 = `${PREFIX}%`;
  const like2 = `${CREATE_PREFIX}%`;

  await query(
    `DELETE FROM wali_murid
     WHERE pemegang LIKE $1 OR murid LIKE $1 OR pemegang LIKE $2 OR murid LIKE $2`,
    [like1, like2]
  );
  await query(
    `DELETE FROM sesi WHERE username LIKE $1 OR username LIKE $2`,
    [like1, like2]
  );
  await query(
    `DELETE FROM akun WHERE username LIKE $1 OR username LIKE $2`,
    [like1, like2]
  );
});

dbTest('semua action admin hanya untuk pemilik_admin', async () => {
  const actions = Object.keys(adminAkunHandlers);

  for (const key of ['murid1', 'ortu', 'guru']) {
    for (const action of actions) {
      const res = await adminAkunHandlers[action]({ token: users[key].token });
      assert.equal(res.ok, false);
      assert.equal(res.error.code, 'FORBIDDEN');
      assert.equal(res.error.message, 'Peran Anda tidak boleh melakukan ini.');
    }
  }

  const res = await adminAkunHandlers['admin.accounts.list']({ token: 'token-salah' });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'UNAUTHORIZED');
  assert.equal(res.error.message, 'Sesi tidak valid atau sudah berakhir. Masuk lagi.');
});

dbTest('admin.accounts.list tidak membocorkan password_hash/salt', async () => {
  const res = await adminAkunHandlers['admin.accounts.list']({ token: users.admin.token });
  assert.equal(res.ok, true);
  assert.ok(Array.isArray(res.accounts));

  for (const account of res.accounts) {
    assert.deepEqual(Object.keys(account).sort(), [
      'dibuat_oleh',
      'dibuat_pada',
      'gagal_beruntun',
      'peran',
      'terkunci_sampai',
      'username',
    ]);
    assert.equal('password_hash' in account, false);
    assert.equal('salt' in account, false);
  }

  assert.ok(res.accounts.some((a) => a.username === users.admin.username));
});

dbTest('admin.accounts.create memvalidasi dan membuat akun', async () => {
  const admin = users.admin;
  const murid = `${CREATE_PREFIX}m1`;
  const guru = `${CREATE_PREFIX}g1`;

  let res = await adminAkunHandlers['admin.accounts.create']({
    token: admin.token,
    username: murid,
    peran: 'murid',
    password: 'K7m2pQ!',
  });
  assert.equal(res.ok, true);
  assert.equal(res.username, murid);
  assert.equal(res.peran, 'murid');

  res = await adminAkunHandlers['admin.accounts.create']({
    token: admin.token,
    username: guru,
    peran: 'guru',
    password: 'K7m2pQ9x!',
  });
  assert.equal(res.ok, true);
  assert.equal(res.username, guru);
  assert.equal(res.peran, 'guru');

  res = await adminAkunHandlers['admin.accounts.create']({
    token: admin.token,
    username: `${CREATE_PREFIX}bad1`,
    peran: 'murid',
    password: 'K7m2p',
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  assert.equal(res.error.message, 'Password minimal 6 karakter, harus ada angka, huruf, dan simbol, tanpa spasi. Tidak ada batas maksimal. Contoh: Kucing-2026!');

  for (const weak of ['123456', 'aaaaaa', 'abcdef']) {
    const r = await adminAkunHandlers['admin.accounts.create']({
      token: admin.token,
      username: `${CREATE_PREFIX}w${weak.slice(0, 3)}`,
      peran: 'murid',
      password: weak,
    });
    assert.equal(r.ok, false);
    assert.equal(r.error.code, 'VALIDATION');
    assert.equal(r.error.message, 'Password minimal 6 karakter, harus ada angka, huruf, dan simbol, tanpa spasi. Tidak ada batas maksimal. Contoh: Kucing-2026!');
  }

  res = await adminAkunHandlers['admin.accounts.create']({
    token: admin.token,
    username: 'xyz',
    peran: 'murid',
    password: 'K7m2pQ!',
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  assert.equal(res.error.message, 'Username murid harus 4–24 karakter (huruf/angka/spasi/titik/underscore/dash).');

  res = await adminAkunHandlers['admin.accounts.create']({
    token: admin.token,
    username: `${CREATE_PREFIX}badrole`,
    peran: 'admin',
    password: 'K7m2pQ9x!',
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  assert.equal(res.error.message, 'peran tidak valid.');

  res = await adminAkunHandlers['admin.accounts.create']({
    token: admin.token,
    username: murid,
    peran: 'murid',
    password: 'K7m2pQ!',
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'CONFLICT');
  assert.equal(res.error.message, 'Username sudah dipakai.');

  const listRes = await adminAkunHandlers['admin.accounts.list']({ token: admin.token });
  const madeMurid = listRes.accounts.find((a) => a.username === murid);
  assert.ok(madeMurid);
  assert.equal(madeMurid.dibuat_oleh, admin.username);
  assert.equal(madeMurid.peran, 'murid');

  const auditRes = await adminAkunHandlers['admin.audit.list']({ token: admin.token, limit: 200 });
  assert.ok(auditRes.audit.some((a) => a.aksi === 'akun_dibuat' && a.rincian === `${murid} (murid)`));
  assert.ok(auditRes.audit.some((a) => a.aksi === 'akun_dibuat' && a.rincian === `${guru} (guru)`));
});

dbTest('admin.audit.list limit dan urutan', async () => {
  const admin = users.admin;
  const murid = `${CREATE_PREFIX}m1`;
  const guru = `${CREATE_PREFIX}g1`;

  const all = await adminAkunHandlers['admin.audit.list']({ token: admin.token });
  assert.equal(all.ok, true);
  assert.ok(all.audit.length <= 100);
  assert.ok(all.audit.some((a) => a.aksi === 'akun_dibuat'));

  const limit5 = await adminAkunHandlers['admin.audit.list']({ token: admin.token, limit: 5 });
  assert.equal(limit5.ok, true);
  assert.ok(limit5.audit.length <= 5);

  const limit500 = await adminAkunHandlers['admin.audit.list']({ token: admin.token, limit: 500 });
  assert.equal(limit500.ok, true);
  assert.ok(limit500.audit.length <= 200);

  const createEvents = limit500.audit.filter(
    (a) =>
      a.aksi === 'akun_dibuat' &&
      (a.rincian === `${murid} (murid)` || a.rincian === `${guru} (guru)`)
  );
  assert.ok(createEvents.length >= 2);

  const iGuru = createEvents.findIndex((e) => e.rincian === `${guru} (guru)`);
  const iMurid = createEvents.findIndex((e) => e.rincian === `${murid} (murid)`);
  assert.ok(iGuru >= 0 && iMurid >= 0 && iGuru < iMurid);
});

dbTest('admin.wali.link menolak input tidak valid', async () => {
  const admin = users.admin;
  const guru = users.guru.username;
  const murid1 = users.murid1.username;
  const murid2 = users.murid2.username;
  const ortu = users.ortu.username;

  let res = await adminAkunHandlers['admin.wali.link']({
    token: admin.token,
    pemegang: guru,
    murid: murid1,
  });
  assert.equal(res.ok, true);
  assert.equal(res.pemegang, guru);
  assert.equal(res.murid, murid1);
  assert.equal(res.peran_pemegang, 'guru');

  res = await adminAkunHandlers['admin.wali.link']({
    token: admin.token,
    pemegang: murid2,
    murid: murid1,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  assert.equal(res.error.message, 'Pemegang harus berperan orang_tua atau guru.');

  res = await adminAkunHandlers['admin.wali.link']({
    token: admin.token,
    pemegang: `ghost-${RUN_ID.slice(0, 8)}`,
    murid: murid1,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'NOT_FOUND');
  assert.equal(res.error.message, 'Akun pemegang tidak ditemukan.');

  res = await adminAkunHandlers['admin.wali.link']({
    token: admin.token,
    pemegang: guru,
    murid: `ghostm${RUN_ID.slice(0, 8)}`,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'NOT_FOUND');
  assert.equal(res.error.message, 'Akun murid tidak ditemukan.');

  res = await adminAkunHandlers['admin.wali.link']({
    token: admin.token,
    pemegang: ortu,
    murid: murid1,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'ALREADY_LINKED');
  assert.equal(res.error.message, 'Murid ini sudah punya pemegang.');

  res = await adminAkunHandlers['admin.wali.link']({
    token: admin.token,
    pemegang: murid1,
    murid: murid1,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  assert.equal(res.error.message, 'Pemegang tidak boleh sama dengan murid.');
});

dbTest('admin.wali.unlink menghapus pemetaan', async () => {
  const admin = users.admin;
  const ortu = users.ortu.username;
  const murid2 = users.murid2.username;

  let link = await adminAkunHandlers['admin.wali.link']({
    token: admin.token,
    pemegang: ortu,
    murid: murid2,
  });
  assert.equal(link.ok, true);

  let res = await adminAkunHandlers['admin.wali.unlink']({
    token: admin.token,
    pemegang: ortu,
    murid: murid2,
  });
  assert.equal(res.ok, true);
  assert.equal(res.pemegang, ortu);
  assert.equal(res.murid, murid2);

  res = await adminAkunHandlers['admin.wali.unlink']({
    token: admin.token,
    pemegang: ortu,
    murid: murid2,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'NOT_FOUND');
  assert.equal(res.error.message, 'Pemetaan tidak ditemukan.');
});

dbTest('admin.wali.list filter', async () => {
  const admin = users.admin;
  const guru = users.guru.username;
  const ortu = users.ortu.username;
  const murid1 = users.murid1.username;
  const murid2 = users.murid2.username;

  const link = await adminAkunHandlers['admin.wali.link']({
    token: admin.token,
    pemegang: ortu,
    murid: murid2,
  });
  assert.equal(link.ok, true);

  const all = await adminAkunHandlers['admin.wali.list']({ token: admin.token });
  assert.equal(all.ok, true);
  assert.ok(all.wali.some((w) => w.pemegang === guru && w.murid === murid1));
  assert.ok(all.wali.some((w) => w.pemegang === ortu && w.murid === murid2));

  const byPemegang = await adminAkunHandlers['admin.wali.list']({
    token: admin.token,
    pemegang: guru,
  });
  assert.equal(byPemegang.ok, true);
  assert.ok(byPemegang.wali.length > 0);
  assert.ok(byPemegang.wali.every((w) => w.pemegang === guru));

  const byMurid = await adminAkunHandlers['admin.wali.list']({
    token: admin.token,
    murid: murid2,
  });
  assert.equal(byMurid.ok, true);
  assert.ok(byMurid.wali.length > 0);
  assert.ok(byMurid.wali.every((w) => w.murid === murid2));
});
