import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';

process.env.NARANUSA_PEPPER = 'PEPPER-UJI';

const { verifyPassword, hashPasswordBaru } = await import('../src/lib/server/auth.ts');

function sha256Hex(s) {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

// ---------- UNIT: verifier tanpa DB ----------

test('unit verifier: bcrypt round-trip', async () => {
  const hash = await hashPasswordBaru('Rahasia-Uji-1');
  const ok = await verifyPassword('Rahasia-Uji-1', { password_hash: hash, salt: '' });
  assert.equal(ok, true);
});

test('unit verifier: password salah -> false', async () => {
  const hash = await hashPasswordBaru('Rahasia-Uji-2');
  const ok = await verifyPassword('Rahasia-Uji-Salah', { password_hash: hash, salt: '' });
  assert.equal(ok, false);
});

test('unit verifier: legacy SHA-256 rumus lama', async () => {
  const salt = 'salttest';
  const password = 'Legacy-Uji-1';
  const legacyHash = sha256Hex('PEPPER-UJI' + ':' + salt + ':' + password);
  const okBenar = await verifyPassword(password, { password_hash: legacyHash, salt });
  assert.equal(okBenar, true);
  const okSalah = await verifyPassword('Password-Salah', { password_hash: legacyHash, salt });
  assert.equal(okSalah, false);
});

test('unit verifier: hash bcrypt corrupt -> false (tidak throw)', async () => {
  const corrupt = '$2b$10$' + 'x'.repeat(53);
  let hasil;
  await assert.doesNotReject(async () => {
    hasil = await verifyPassword('apa-saja', { password_hash: corrupt, salt: '' });
  });
  assert.equal(hasil, false);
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
    const { query } = auth;
    const handlers = await import('../src/lib/server/handlers/auth.ts');

    const prefix = () => 'uji-f1-' + randomBytes(4).toString('hex');

    async function cleanup(username) {
      try {
        await query('DELETE FROM sesi WHERE username = $1', [username]);
      } catch {
        try { await query('DELETE FROM sesi WHERE username = $1', [username]); } catch {}
      }
      try { await query('DELETE FROM audit WHERE pelaku = $1', [username]); } catch {}
      try { await query('DELETE FROM akun WHERE username = $1', [username]); } catch {}
    }

    async function seedAkun({ username, password, peran, salt, legacy }) {
      let password_hash;
      let finalSalt;
      if (legacy) {
        finalSalt = salt || 'salttest';
        password_hash = sha256Hex('PEPPER-UJI' + ':' + finalSalt + ':' + password);
      } else {
        finalSalt = '';
        password_hash = await hashPasswordBaru(password);
      }
      await query(
        'INSERT INTO akun (username, password_hash, salt, peran, nama_tampilan) VALUES ($1, $2, $3, $4, $5)',
        [username, password_hash, finalSalt, peran, null]
      );
    }

    test('DB: login sukses mengembalikan token + username + peran', async () => {
      const username = prefix();
      try {
        await seedAkun({ username, password: 'Pass-Uji-1', peran: 'murid' });
        const res = await handlers.authLogin({ action: 'auth.login', username, password: 'Pass-Uji-1' });
        assert.equal(res.ok, true);
        assert.equal(typeof res.token, 'string');
        assert.ok(res.token.length > 0);
        assert.equal(res.username, username);
        assert.ok(res.peran === 'murid' || (Array.isArray(res.peran) && res.peran.includes('murid')));
      } finally {
        await cleanup(username);
      }
    });

    test('DB: login legacy memigrasikan hash ke bcrypt', async () => {
      const username = prefix();
      try {
        await seedAkun({ username, password: 'Legacy-Uji-1', peran: 'murid', legacy: true, salt: 'salttest' });
        const res = await handlers.authLogin({ action: 'auth.login', username, password: 'Legacy-Uji-1' });
        assert.equal(res.ok, true);
        const qres = await query('SELECT password_hash, salt FROM akun WHERE username = $1', [username]);
        assert.equal(qres.rows.length, 1);
        assert.ok(qres.rows[0].password_hash.startsWith('$2'));
        assert.equal(qres.rows[0].salt, '');
      } finally {
        await cleanup(username);
      }
    });

    test('DB: 5x password salah -> login ke-6 ditolak walau benar (terkunci)', async () => {
      const username = prefix();
      try {
        await seedAkun({ username, password: 'Pass-Kunci-1', peran: 'murid' });
        for (let i = 0; i < 5; i++) {
          const res = await handlers.authLogin({ action: 'auth.login', username, password: 'Salah-' + i });
          assert.equal(res.ok, false);
        }
        const res6 = await handlers.authLogin({ action: 'auth.login', username, password: 'Pass-Kunci-1' });
        assert.equal(res6.ok, false);
      } finally {
        await cleanup(username);
      }
    });

    test('DB: logout membuat token tidak valid lagi', async () => {
      const username = prefix();
      try {
        await seedAkun({ username, password: 'Pass-Logout-1', peran: 'murid' });
        const login = await handlers.authLogin({ action: 'auth.login', username, password: 'Pass-Logout-1' });
        assert.equal(login.ok, true);
        const token = login.token;

        const out = await handlers.authLogout({ action: 'auth.logout' }, { token });
        assert.equal(out.ok, true);

        const me = await handlers.meGet({ action: 'me.get' }, { token });
        assert.equal(me.ok, false);
      } finally {
        await cleanup(username);
      }
    });

    test('DB: resetPassword oleh pemilik_admin mengubah password + mematikan semua sesi target', async () => {
      const adminUser = prefix();
      const targetUser = prefix();
      try {
        await seedAkun({ username: adminUser, password: 'Pass-Admin-1', peran: 'pemilik_admin' });
        await seedAkun({ username: targetUser, password: 'Pass-Target-1', peran: 'murid' });

        const adminLogin = await handlers.authLogin({ action: 'auth.login', username: adminUser, password: 'Pass-Admin-1' });
        assert.equal(adminLogin.ok, true);
        const adminToken = adminLogin.token;

        const targetLogin = await handlers.authLogin({ action: 'auth.login', username: targetUser, password: 'Pass-Target-1' });
        assert.equal(targetLogin.ok, true);
        const targetToken = targetLogin.token;

        const newPass = 'Baru12!';
        const res = await handlers.authResetPassword(
          { action: 'auth.resetPassword', username: targetUser, password: newPass },
          { token: adminToken }
        );
        assert.equal(res.ok, true);

        const targetMe = await handlers.meGet({ action: 'me.get' }, { token: targetToken });
        assert.equal(targetMe.ok, false);

        const loginLama = await handlers.authLogin({ action: 'auth.login', username: targetUser, password: 'Pass-Target-1' });
        assert.equal(loginLama.ok, false);

        const loginBaru = await handlers.authLogin({ action: 'auth.login', username: targetUser, password: newPass });
        assert.equal(loginBaru.ok, true);
      } finally {
        await cleanup(adminUser);
        await cleanup(targetUser);
      }
    });

    test('DB: me.get fallback nama_tampilan=username + karakter=nara', async () => {
      const username = prefix();
      try {
        await seedAkun({ username, password: 'Pass-Me-1', peran: 'murid' });
        const login = await handlers.authLogin({ action: 'auth.login', username, password: 'Pass-Me-1' });
        assert.equal(login.ok, true);

        const me = await handlers.meGet({ action: 'me.get' }, { token: login.token });
        assert.equal(me.ok, true);
        assert.equal(me.nama_tampilan, username);
        assert.equal(me.karakter, 'nara');
      } finally {
        await cleanup(username);
      }
    });

    test('DB: me.setKarakter menolak karakter di luar daftar', async () => {
      const username = prefix();
      try {
        await seedAkun({ username, password: 'Pass-Kar-1', peran: 'murid' });
        const login = await handlers.authLogin({ action: 'auth.login', username, password: 'Pass-Kar-1' });
        assert.equal(login.ok, true);

        const res = await handlers.meSetKarakter(
          { action: 'me.setKarakter', karakter: 'karakter-tidak-ada-xyz' },
          { token: login.token }
        );
        assert.equal(res.ok, false);
      } finally {
        await cleanup(username);
      }
    });

    test('DB: akun.setNamaTampilan oleh orang_tua tak terpetakan ditolak FORBIDDEN', async () => {
      const username = prefix();
      try {
        await seedAkun({ username, password: 'Pass-Ortu-1', peran: 'orang_tua' });
        const login = await handlers.authLogin({ action: 'auth.login', username, password: 'Pass-Ortu-1' });
        assert.equal(login.ok, true);

        const res = await handlers.akunSetNamaTampilan(
          { action: 'akun.setNamaTampilan', username: 'uji-f1-target-tidak-ada', nama_tampilan: 'Nama Baru' },
          { token: login.token }
        );
        assert.equal(res.ok, false);
        assert.equal(res.error?.code, 'FORBIDDEN');
      } finally {
        await cleanup(username);
      }
    });
  }
} else {
  test('tes DB dilewati', (t) => {
    t.skip(SKIP_DB_PESAN);
  });
}
