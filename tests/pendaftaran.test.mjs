process.env.NARANUSA_PEPPER = 'PEPPER-UJI';
if (!process.env.DB_SCHEMA) process.env.DB_SCHEMA = 'naranusa_staging';

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { query } from '../src/lib/server/db.ts';
import { generateToken, hashPasswordBaru, hashToken } from '../src/lib/server/auth.ts';
import {
  __setEmailProviderForTest,
  EMAIL_PROVIDER_BELUM_DIKONFIGURASI,
  getEmailProvider,
} from '../src/lib/server/email.ts';
import {
  normalizeEmail,
  passwordRuleMessage,
  validEmail,
  validNamaTampilan,
  validPasswordForRole,
} from '../src/lib/server/handlers/auth.ts';
import * as pendaftaran from '../src/lib/server/handlers/pendaftaran.ts';
import { authLogin } from '../src/lib/server/handlers/auth.ts';

const DB_SCHEMA = process.env.DB_SCHEMA || 'naranusa_staging';
const SKIP_DB = !process.env.DATABASE_URL || DB_SCHEMA === 'naranusa';
const dbTest = SKIP_DB ? test.skip : test;

const PREFIX = 'uji-p2-' + randomBytes(4).toString('hex');
const emailUntuk = (nama) => `${PREFIX}-${nama}@contoh.id`;

// ---------- UNIT: validator + stub (tanpa DB, SELALU jalan) ----------

test('unit password: minimal 6/8, komposisi, tanpa spasi, tanpa batas maks', () => {
  // Valid: murid 6 karakter + simbol; wali 8 karakter + simbol.
  assert.equal(validPasswordForRole('Ab1!cd', 'murid'), true);
  assert.equal(validPasswordForRole('Ab1!cdef', 'orang_tua'), true);
  // 30 karakter yang valid HARUS lolos (tanpa batas maks).
  assert.equal(validPasswordForRole('Kucing-2026!PanjangSekali123', 'orang_tua'), true);
  assert.equal(validPasswordForRole('Kucing-2026!PanjangSekali123', 'murid'), true);
  // Tepat 6 karakter TANPA simbol HARUS ditolak (komposisi).
  assert.equal(validPasswordForRole('Abc123', 'murid'), false);
  assert.equal(validPasswordForRole('K7m2pQ', 'murid'), false);
  // Terlalu pendek ditolak.
  assert.equal(validPasswordForRole('Ab1!c', 'murid'), false);
  assert.equal(validPasswordForRole('Ab1!cde', 'orang_tua'), false);
  // Spasi ditolak.
  assert.equal(validPasswordForRole('Ab1! cd', 'murid'), false);
  // Tanpa angka / tanpa huruf / tanpa simbol ditolak.
  assert.equal(validPasswordForRole('Abcdef!', 'murid'), false);
  assert.equal(validPasswordForRole('Ab12345', 'murid'), false);
  assert.equal(validPasswordForRole('123456!', 'murid'), false);
  // Aturan lama tetap: umum, semua sama, berurutan, sama dengan username.
  assert.equal(validPasswordForRole('123456', 'murid'), false);
  assert.equal(validPasswordForRole('aaaaaa!', 'murid'), false);
  // 'abcdef' berurutan dan tanpa angka/simbol -> ditolak (komposisi).
  // Catatan: cek berurutan lama hanya berlaku bila SEMUA karakter digit atau
  // SEMUA huruf — di bawah aturan komposisi baru, 'abcdef1!' justru valid.
  assert.equal(validPasswordForRole('abcdef', 'murid'), false);
  assert.equal(validPasswordForRole('abcdef1!', 'murid'), true);
  assert.equal(validPasswordForRole('Kucing-2026!', 'murid', 'kucing-2026!'), false);
  // Bukan string ditolak.
  assert.equal(validPasswordForRole(123456, 'murid'), false);
  assert.equal(validPasswordForRole(null, 'murid'), false);
});

test('unit passwordRuleMessage menyebut minimal + contoh', () => {
  assert.match(passwordRuleMessage('murid'), /minimal 6 karakter/);
  assert.match(passwordRuleMessage('orang_tua'), /minimal 8 karakter/);
  assert.match(passwordRuleMessage('murid'), /angka, huruf, dan simbol/);
  assert.match(passwordRuleMessage('murid'), /Tidak ada batas maksimal/);
});

test('unit email: format + normalisasi', () => {
  assert.equal(validEmail('Andri@Contoh.ID'), true);
  assert.equal(normalizeEmail('  Andri@Contoh.ID '), 'andri@contoh.id');
  assert.equal(validEmail('tanpa-at.com'), false);
  assert.equal(validEmail('dua@@contoh.id'), false);
  assert.equal(validEmail('spasi @contoh.id'), false);
  assert.equal(validEmail('a@b'), false);
  assert.equal(validEmail('a@.contoh.id'), false);
  assert.equal(validEmail('a@contoh..id'), false);
  assert.equal(validEmail(''), false);
  assert.equal(validEmail(null), false);
});

test('unit nama tampilan: tanpa batas maks', () => {
  assert.equal(validNamaTampilan('Andri'), true);
  assert.equal(validNamaTampilan('x'.repeat(100)), true);
  assert.equal(validNamaTampilan(''), false);
  assert.equal(validNamaTampilan('   '), false);
  assert.equal(validNamaTampilan(123), false);
});

test('unit stub email: selalu tidak-ok dan tidak memanggil HTTP', async () => {
  const fetchAsli = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error('fetch tidak boleh dipanggil oleh stub 2A');
  };
  try {
    const provider = getEmailProvider();
    const r1 = await provider.sendVerificationEmail({ to: 'a@contoh.id', nama: 'A', tautan: 'https://x/verifikasi/?token=t' });
    assert.equal(r1.ok, false);
    assert.equal(r1.error, EMAIL_PROVIDER_BELUM_DIKONFIGURASI);
    const r2 = await provider.sendPasswordResetEmail({ to: 'a@contoh.id', nama: 'A', tautan: 'https://x/lupa-password/?token=t' });
    assert.equal(r2.ok, false);
    assert.equal(r2.error, EMAIL_PROVIDER_BELUM_DIKONFIGURASI);
  } finally {
    globalThis.fetch = fetchAsli;
  }
});

test('unit __setEmailProviderForTest: provider fake bisa diganti dan dikembalikan', async () => {
  __setEmailProviderForTest({
    sendVerificationEmail: async () => ({ ok: true }),
    sendPasswordResetEmail: async () => ({ ok: true }),
  });
  const r = await getEmailProvider().sendVerificationEmail({ to: 'a@contoh.id', nama: 'A', tautan: 'https://x/' });
  assert.equal(r.ok, true);
  __setEmailProviderForTest(null);
  const r2 = await getEmailProvider().sendVerificationEmail({ to: 'a@contoh.id', nama: 'A', tautan: 'https://x/' });
  assert.equal(r2.ok, false);
});

// ---------- TES DB ----------

const panggilanEmail = [];
const providerPalsu = {
  sendVerificationEmail: async (p) => {
    panggilanEmail.push({ jenis: 'verifikasi', ...p });
    return { ok: true };
  },
  sendPasswordResetEmail: async (p) => {
    panggilanEmail.push({ jenis: 'reset', ...p });
    return { ok: true };
  },
};

before(async () => {
  if (SKIP_DB) return;
  __setEmailProviderForTest(providerPalsu);
});

after(async () => {
  if (SKIP_DB) return;
  __setEmailProviderForTest(null);
  const pola = `${PREFIX}%`;
  await query(`DELETE FROM token_email WHERE username LIKE $1 OR email LIKE $1`, [pola]);
  await query(`DELETE FROM permintaan_verifikasi_manual WHERE username LIKE $1 OR email LIKE $1`, [pola]);
  await query(`DELETE FROM batas_laju WHERE kunci LIKE $1 OR kunci LIKE $2`, [`%${PREFIX}%`, `ip:${PREFIX}%`]);
  await query(`DELETE FROM catatan_persetujuan WHERE pemegang LIKE $1 OR murid LIKE $1`, [pola]);
  await query(`DELETE FROM wali_murid WHERE pemegang LIKE $1 OR murid LIKE $1`, [pola]);
  await query(`DELETE FROM sesi WHERE username LIKE $1`, [pola]);
  await query(`DELETE FROM audit WHERE pelaku LIKE $1`, [pola]);
  await query(`DELETE FROM akun WHERE username LIKE $1`, [pola]);
});

async function buatTokenLangsung(username, email, tujuan) {
  const token = generateToken();
  await query(
    `INSERT INTO token_email (username, email, tujuan, token_hash, berlaku_sampai, dibuat_pada)
     VALUES ($1, $2, $3, $4, NOW() + INTERVAL '1 hour', NOW())`,
    [username, email, tujuan, hashToken(token)],
  );
  return token;
}

async function daftarWali(nama, ipUnik) {
  const username = `${PREFIX}-${nama}`;
  const email = emailUntuk(nama);
  const res = await pendaftaran.pendaftaranDaftar({
    nama: `Wali ${nama}`,
    email,
    no_hp: '081234567890',
    username,
    password: 'Kucing-2026!',
    persetujuan: true,
    _ip: ipUnik || `ip-${PREFIX}-${nama}`,
  });
  assert.equal(res.ok, true, `daftar ${nama} gagal: ${JSON.stringify(res.error || res)}`);
  return { username, email };
}

dbTest('DB: daftar wali -> akun belum terverifikasi + token hash (bukan plaintext)', async () => {
  const { username, email } = await daftarWali('d1');
  const akun = await query(
    'SELECT username, peran, email, email_terverifikasi, no_hp FROM akun WHERE username = $1',
    [username],
  );
  assert.equal(akun.rows.length, 1);
  assert.equal(akun.rows[0].peran, 'orang_tua');
  assert.equal(akun.rows[0].email, email);
  assert.equal(akun.rows[0].email_terverifikasi, false);
  assert.equal(akun.rows[0].no_hp, '081234567890');
  const token = await query(
    'SELECT token_hash, berlaku_sampai, dipakai_pada FROM token_email WHERE username = $1 AND tujuan = $2',
    [username, 'verifikasi'],
  );
  assert.equal(token.rows.length, 1);
  assert.equal(token.rows[0].dipakai_pada, null);
  assert.ok(token.rows[0].token_hash.length === 64);
  assert.ok(new Date(token.rows[0].berlaku_sampai).getTime() > Date.now());
  // Provider palsu dipanggil (bukan stub) — email "terkirim" di tes.
  assert.ok(panggilanEmail.some((p) => p.jenis === 'verifikasi' && p.to === email));
});

dbTest('DB: username/email bentrok -> CONFLICT; persetujuan wajib true', async () => {
  const { username, email } = await daftarWali('d2');
  let res = await pendaftaran.pendaftaranDaftar({
    nama: 'Wali lain', email: emailUntuk('d2x'), username, password: 'Kucing-2026!', persetujuan: true,
    _ip: `ip-${PREFIX}-d2a`,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'CONFLICT');
  res = await pendaftaran.pendaftaranDaftar({
    nama: 'Wali lain', email, username: `${PREFIX}-d2y`, password: 'Kucing-2026!', persetujuan: true,
    _ip: `ip-${PREFIX}-d2b`,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'CONFLICT');
  res = await pendaftaran.pendaftaranDaftar({
    nama: 'Wali lain', email: emailUntuk('d2z'), username: `${PREFIX}-d2z`, password: 'Kucing-2026!',
    persetujuan: false, _ip: `ip-${PREFIX}-d2c`,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
});

dbTest('DB: cek live username/email', async () => {
  const { username, email } = await daftarWali('d3');
  let res = await pendaftaran.pendaftaranCekUsername({ username, _ip: `ip-${PREFIX}-d3a` });
  assert.equal(res.ok, true);
  assert.equal(res.tersedia, false);
  res = await pendaftaran.pendaftaranCekUsername({ username: `${PREFIX}-belum-ada`, _ip: `ip-${PREFIX}-d3b` });
  assert.equal(res.ok, true);
  assert.equal(res.tersedia, true);
  res = await pendaftaran.pendaftaranCekEmail({ email, _ip: `ip-${PREFIX}-d3c` });
  assert.equal(res.ok, true);
  assert.equal(res.tersedia, false);
  res = await pendaftaran.pendaftaranCekEmail({ email: emailUntuk('belum-ada'), _ip: `ip-${PREFIX}-d3d` });
  assert.equal(res.ok, true);
  assert.equal(res.tersedia, true);
  res = await pendaftaran.pendaftaranCekUsername({ username: 'ab', _ip: `ip-${PREFIX}-d3e` });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
});

dbTest('DB: verifikasi token -> aktif; token tidak bisa dipakai 2x; token kedaluwarsa ditolak', async () => {
  const { username, email } = await daftarWali('d4');
  const token = await buatTokenLangsung(username, email, 'verifikasi');
  let res = await pendaftaran.pendaftaranVerifikasi({ token });
  assert.equal(res.ok, true);
  assert.equal(res.username, username);
  const akun = await query('SELECT email_terverifikasi FROM akun WHERE username = $1', [username]);
  assert.equal(akun.rows[0].email_terverifikasi, true);
  // Dipakai kedua kali -> ditolak.
  res = await pendaftaran.pendaftaranVerifikasi({ token });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  // Token kedaluwarsa -> ditolak.
  const { username: u2, email: e2 } = await daftarWali('d4b');
  const token2 = await buatTokenLangsung(u2, e2, 'verifikasi');
  await query(
    `UPDATE token_email SET berlaku_sampai = NOW() - INTERVAL '1 hour' WHERE token_hash = $1`,
    [hashToken(token2)],
  );
  res = await pendaftaran.pendaftaranVerifikasi({ token: token2 });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'VALIDATION');
  // Token asal-asalan -> ditolak.
  res = await pendaftaran.pendaftaranVerifikasi({ token: 'tidak-ada-token' });
  assert.equal(res.ok, false);
});

dbTest('DB: kirim ulang -> token lama invalid; akun sudah terverifikasi -> ok', async () => {
  const { username, email } = await daftarWali('d5');
  const tokenLama = await buatTokenLangsung(username, email, 'verifikasi');
  const res = await pendaftaran.pendaftaranKirimUlang({ username });
  assert.equal(res.ok, true);
  assert.equal(res.verifikasiTerkirim, true);
  // Token lama sudah diinvalidasi oleh kirim ulang.
  const cek = await pendaftaran.pendaftaranVerifikasi({ token: tokenLama });
  assert.equal(cek.ok, false);
  // Akun sudah terverifikasi -> kirim ulang menjawab ok + sudahTerverifikasi.
  const tokenBaru = await buatTokenLangsung(username, email, 'verifikasi');
  const v = await pendaftaran.pendaftaranVerifikasi({ token: tokenBaru });
  assert.equal(v.ok, true);
  const ulang = await pendaftaran.pendaftaranKirimUlang({ username });
  assert.equal(ulang.ok, true);
  assert.equal(ulang.sudahTerverifikasi, true);
});

dbTest('DB: ganti email -> email baru + token baru', async () => {
  const { username, email } = await daftarWali('d6');
  const emailBaru = emailUntuk('d6-baru');
  const res = await pendaftaran.pendaftaranGantiEmail({
    username, password: 'Kucing-2026!', emailBaru,
  });
  assert.equal(res.ok, true);
  assert.equal(res.email, emailBaru);
  const akun = await query('SELECT email FROM akun WHERE username = $1', [username]);
  assert.equal(akun.rows[0].email, emailBaru);
  const token = await query(
    `SELECT email FROM token_email WHERE username = $1 AND tujuan = 'verifikasi' AND dipakai_pada IS NULL ORDER BY dibuat_pada DESC LIMIT 1`,
    [username],
  );
  assert.equal(token.rows[0].email, emailBaru);
  // Password salah -> ditolak tanpa membocorkan apa pun.
  const salah = await pendaftaran.pendaftaranGantiEmail({
    username, password: 'Salah-2026!', emailBaru: emailUntuk('d6-salah'),
  });
  assert.equal(salah.ok, false);
  assert.equal(salah.error.message, 'Username atau password salah.');
});

dbTest('DB: minta bantuan -> baris tercatat status menunggu', async () => {
  const { username, email } = await daftarWali('d7');
  const res = await pendaftaran.pendaftaranMintaBantuan({
    username, email, pesan: 'Email verifikasi tidak sampai.',
  });
  assert.equal(res.ok, true);
  const baris = await query(
    `SELECT username, email, pesan, status FROM permintaan_verifikasi_manual WHERE email = $1`,
    [email],
  );
  assert.equal(baris.rows.length, 1);
  assert.equal(baris.rows[0].username, username);
  assert.equal(baris.rows[0].status, 'menunggu');
});

dbTest('DB: buat anak -> akun murid + wali_murid + catatan_persetujuan', async () => {
  const { username, email } = await daftarWali('d8');
  const token = await buatTokenLangsung(username, email, 'verifikasi');
  const v = await pendaftaran.pendaftaranVerifikasi({ token });
  assert.equal(v.ok, true);
  const login = await authLogin({ username, password: 'Kucing-2026!' });
  assert.equal(login.ok, true);
  const anak = `${PREFIX}-anak8`;
  const res = await pendaftaran.anakBuat(
    { token: login.token, username: anak, password: 'Kucing-2026!', jenjang: 'K4', nama_tampilan: 'Anak Delapan' },
  );
  assert.equal(res.ok, true);
  assert.equal(res.username, anak);
  assert.equal(res.jenjang, 'K4');
  const akunAnak = await query('SELECT peran, dibuat_oleh FROM akun WHERE username = $1', [anak]);
  assert.equal(akunAnak.rows[0].peran, 'murid');
  assert.equal(akunAnak.rows[0].dibuat_oleh, username);
  const tautan = await query('SELECT pemegang, murid FROM wali_murid WHERE murid = $1', [anak]);
  assert.equal(tautan.rows[0].pemegang, username);
  const setuju = await query(
    'SELECT pemegang, murid, versi_kebijakan, tujuan FROM catatan_persetujuan WHERE murid = $1',
    [anak],
  );
  assert.equal(setuju.rows[0].pemegang, username);
  assert.equal(setuju.rows[0].versi_kebijakan, '1.0');
  assert.ok(Array.isArray(setuju.rows[0].tujuan));
  assert.equal(setuju.rows[0].tujuan.length, 6);
  // Username anak bentrok -> CONFLICT.
  const bentrok = await pendaftaran.anakBuat(
    { token: login.token, username: anak, password: 'Kucing-2026!', jenjang: 'K4', nama_tampilan: 'Anak Lagi' },
  );
  assert.equal(bentrok.ok, false);
  assert.equal(bentrok.error.code, 'CONFLICT');
  // Password lemah ditolak jelas.
  const lemah = await pendaftaran.anakBuat(
    { token: login.token, username: `${PREFIX}-anak8b`, password: 'lemah', jenjang: 'K4', nama_tampilan: 'Anak Lemah' },
  );
  assert.equal(lemah.ok, false);
  assert.equal(lemah.error.code, 'VALIDATION');
});

dbTest('DB: reset via token -> password baru bisa login + sesi lama mati', async () => {
  const { username, email } = await daftarWali('d9');
  const tokenV = await buatTokenLangsung(username, email, 'verifikasi');
  assert.equal((await pendaftaran.pendaftaranVerifikasi({ token: tokenV })).ok, true);
  const login = await authLogin({ username, password: 'Kucing-2026!' });
  assert.equal(login.ok, true);
  const sesiLama = login.token;
  const tokenR = await buatTokenLangsung(username, email, 'reset_password');
  const { authResetDenganToken } = await import('../src/lib/server/handlers/auth.ts');
  const reset = await authResetDenganToken({ token: tokenR, password: 'Baru-2026!' });
  assert.equal(reset.ok, true);
  // Sesi lama mati.
  const { meGet } = await import('../src/lib/server/handlers/auth.ts');
  const me = await meGet({ action: 'me.get' }, { token: sesiLama });
  assert.equal(me.ok, false);
  // Password lama ditolak, baru diterima.
  assert.equal((await authLogin({ username, password: 'Kucing-2026!' })).ok, false);
  assert.equal((await authLogin({ username, password: 'Baru-2026!' })).ok, true);
  // Token reset tidak bisa dipakai 2x.
  const ulang = await authResetDenganToken({ token: tokenR, password: 'Lain-2026!' });
  assert.equal(ulang.ok, false);
});

dbTest('DB: minta reset untuk email tak ada -> tetap ok generik', async () => {
  const { authMintaReset } = await import('../src/lib/server/handlers/auth.ts');
  const res = await authMintaReset({ email: emailUntuk('tidak-ada') });
  assert.equal(res.ok, true);
  assert.equal(res.resetTerkirim, false);
});

dbTest('DB: login akun belum terverifikasi ditolak tanpa sesi; akun lama (email NULL) tetap bisa login', async () => {
  const { username } = await daftarWali('d10');
  const login = await authLogin({ username, password: 'Kucing-2026!' });
  assert.equal(login.ok, false);
  assert.equal(login.error.code, 'UNAUTHORIZED');
  assert.match(login.error.message, /belum terverifikasi/);
  assert.equal(login.token, undefined);
  // Akun lama tanpa email tetap bisa login.
  const lama = `${PREFIX}-lama10`;
  const hash = await hashPasswordBaru('Kucing-2026!');
  await query(
    `INSERT INTO akun (username, peran, password_hash, salt, gagal_beruntun, terkunci_sampai, dibuat_pada)
     VALUES ($1, 'murid', $2, '', 0, NULL, NOW())`,
    [lama, hash],
  );
  const loginLama = await authLogin({ username: lama, password: 'Kucing-2026!' });
  assert.equal(loginLama.ok, true);
  assert.ok(typeof loginLama.token === 'string');
});
