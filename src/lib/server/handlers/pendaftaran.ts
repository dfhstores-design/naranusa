// Handler pendaftaran wali + akun anak — Fase 2 Slice 2A.
// Pendaftaran publik (wali daftar dulu, verifikasi email, lalu buat akun anak).
// Pengiriman email HANYA lewat interface EmailProvider (stub di 2A —
// TIDAK ada email sungguhan yang dikirim; lihat src/lib/server/email.ts).

import type { PoolClient } from 'pg';
import {
  type AuthContext,
  hashPasswordBaru,
  requireAuth,
  verifyPassword,
  withTransaction,
} from '../auth.ts';
import { err, ok, type ApiEnvelope } from '../errors.ts';
import { query as queryDb } from '../db.ts';
import {
  EMAIL_PROVIDER_BELUM_DIKONFIGURASI,
  buatTautanVerifikasi,
  getEmailProvider,
} from '../email.ts';
import {
  BatasLajuError,
  auditTx,
  buatTokenEmail,
  cekBatasLaju,
  isBusyError,
  normalizeEmail,
  normalizeUsername,
  pakaiTokenEmail,
  validEmail,
  validNamaTampilan,
  validPasswordForRole,
  validUsername,
  validUsernameForRole,
} from './auth.ts';

type Body = Record<string, unknown>;

/** Batas laju Slice 2A (brief §4.1). Angka-angka ini konstanta kode, bukan DB. */
export const BATAS_LAJU = {
  daftarPerIpPerJam: 5,
  daftarPerEmailPerJam: 3,
  cekPerIpPerMenit: 30,
  kirimUlangJedaDetik: 60,
  kirimUlangPerEmailPerHari: 5,
  mintaBantuanPerIpPerJam: 5,
} as const;

export const VERSI_KEBIJAKAN = '1.0';

/** Tujuan persetujuan (draf Kebijakan Privasi §3) — dicatat di catatan_persetujuan. */
export const TUJUAN_PERSETUJUAN = [
  'Memverifikasi akun wali.',
  'Membuat dan mengelola akun anak.',
  'Mengatur langganan dan pembayaran.',
  'Mencatat dan menampilkan progres belajar anak.',
  'Memulihkan akun (reset password).',
  'Menghubungi wali soal akun dan langganannya.',
] as const;

export const JENJANG_VALID = ['K1', 'K2', 'K3', 'K4', 'K5', 'K6'] as const;

/**
 * IP pemanggil: route menyisipkan body._ip dari header x-forwarded-for
 * (entri pertama) bila ada, fallback '-'. Jangan pernah memblokir permanen.
 */
function ipDari(body: Body): string {
  const ip = body._ip;
  if (typeof ip === 'string' && ip.trim() !== '') return ip.trim();
  return '-';
}

function kunciIp(body: Body): string {
  return `ip:${ipDari(body)}`;
}

function validNoHp(noHp: unknown): boolean {
  if (typeof noHp !== 'string') return false;
  const t = noHp.trim();
  if (t === '') return true; // opsional
  return /^[+0-9\s-]{6,20}$/.test(t);
}

function isUniqueViolation(e: unknown): boolean {
  return (e as { code?: string } | null)?.code === '23505';
}

async function usernameDipakai(client: PoolClient, username: string): Promise<boolean> {
  const res = await client.query('SELECT 1 FROM akun WHERE username = $1 LIMIT 1', [username]);
  return (res.rowCount ?? 0) > 0;
}

async function emailDipakai(client: PoolClient, email: string): Promise<boolean> {
  const res = await client.query('SELECT 1 FROM akun WHERE email = $1 LIMIT 1', [email]);
  return (res.rowCount ?? 0) > 0;
}

interface AkunPendaftaranRow {
  username: string;
  email: string | null;
  nama_tampilan: string | null;
  email_terverifikasi: boolean | null;
}

// ============================================================
// pendaftaran.cekUsername — publik
// ============================================================
export async function pendaftaranCekUsername(body: Body): Promise<ApiEnvelope> {
  const username = normalizeUsername(body.username);
  if (!validUsername(username)) {
    return err('VALIDATION', 'Username tidak valid (3–32 karakter, huruf/angka/spasi/titik/underscore/dash).');
  }
  try {
    const tersedia = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      await cekBatasLaju(
        client,
        kunciIp(body),
        'pendaftaran.cekUsername',
        BATAS_LAJU.cekPerIpPerMenit,
        60 * 1000,
        'Terlalu banyak permintaan. Coba lagi sebentar.',
      );
      return !(await usernameDipakai(client, username));
    });
    return ok({ tersedia });
  } catch (e) {
    if (e instanceof BatasLajuError) return err('VALIDATION', e.message);
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }
}

// ============================================================
// pendaftaran.cekEmail — publik
// ============================================================
export async function pendaftaranCekEmail(body: Body): Promise<ApiEnvelope> {
  const email = normalizeEmail(body.email);
  if (!validEmail(email)) {
    return err('VALIDATION', 'Format email tidak valid.');
  }
  try {
    const tersedia = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      await cekBatasLaju(
        client,
        kunciIp(body),
        'pendaftaran.cekEmail',
        BATAS_LAJU.cekPerIpPerMenit,
        60 * 1000,
        'Terlalu banyak permintaan. Coba lagi sebentar.',
      );
      return !(await emailDipakai(client, email));
    });
    return ok({ tersedia });
  } catch (e) {
    if (e instanceof BatasLajuError) return err('VALIDATION', e.message);
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }
}

// ============================================================
// pendaftaran.daftar — publik
// ============================================================
export async function pendaftaranDaftar(body: Body): Promise<ApiEnvelope> {
  if (body.persetujuan !== true) {
    return err(
      'VALIDATION',
      'Centang persetujuan setelah membaca Kebijakan Privasi dan Syarat dan Ketentuan.',
    );
  }
  const nama = typeof body.nama === 'string' ? body.nama.trim() : '';
  const email = normalizeEmail(body.email);
  const noHp = typeof body.no_hp === 'string' ? body.no_hp.trim() : '';
  const username = normalizeUsername(body.username);
  const password = body.password;
  if (!validNamaTampilan(nama)) {
    return err('VALIDATION', 'Nama wajib diisi.');
  }
  if (!validEmail(email)) {
    return err('VALIDATION', 'Format email tidak valid.');
  }
  if (!validNoHp(noHp)) {
    return err('VALIDATION', 'Nomor HP hanya boleh berisi angka, spasi, dash, dan +.');
  }
  if (!validUsername(username)) {
    return err('VALIDATION', 'Username tidak valid (3–32 karakter, huruf/angka/spasi/titik/underscore/dash).');
  }
  if (!validPasswordForRole(password, 'orang_tua', username)) {
    return err(
      'VALIDATION',
      'Password minimal 8 karakter, harus ada angka, huruf, dan simbol, tanpa spasi. Tidak ada batas maksimal. Contoh: Kucing-2026!',
    );
  }

  type Hasil =
    | { kind: 'username-bentrok' }
    | { kind: 'email-bentrok' }
    | { kind: 'ok'; terkirim: boolean };
  let hasil: Hasil;
  try {
    hasil = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      await cekBatasLaju(
        client,
        kunciIp(body),
        'pendaftaran.daftar',
        BATAS_LAJU.daftarPerIpPerJam,
        60 * 60 * 1000,
        'Terlalu banyak pendaftaran dari perangkat ini. Coba lagi nanti.',
      );
      await cekBatasLaju(
        client,
        `email:${email}`,
        'pendaftaran.daftar',
        BATAS_LAJU.daftarPerEmailPerJam,
        60 * 60 * 1000,
        'Terlalu banyak pendaftaran untuk email ini. Coba lagi nanti.',
      );
      if (await usernameDipakai(client, username)) return { kind: 'username-bentrok' } as const;
      if (await emailDipakai(client, email)) return { kind: 'email-bentrok' } as const;

      const hash = hashPasswordBaru(password as string);
      await client.query(
        `INSERT INTO akun (username, peran, password_hash, salt, hash_ver, gagal_beruntun,
          terkunci_sampai, dibuat_oleh, dibuat_pada, nama_tampilan, email, email_terverifikasi, no_hp)
         VALUES ($1, 'orang_tua', $2, '', 'bcrypt-10', 0, NULL, $1, NOW(), $3, $4, false, $5)`,
        [username, hash, nama, email, noHp === '' ? null : noHp],
      );
      const token = await buatTokenEmail(client, { username, email, tujuan: 'verifikasi' });
      let kirim: { ok: boolean; error?: string };
      try {
        kirim = await getEmailProvider().sendVerificationEmail({
          to: email,
          nama,
          tautan: buatTautanVerifikasi(token),
        });
      } catch {
        kirim = { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
      }
      const status = kirim.ok ? 'terkirim' : 'belum_dikonfigurasi';
      await auditTx(client, username, 'wali_daftar', `${username} (${status})`);
      return { kind: 'ok', terkirim: kirim.ok } as const;
    });
  } catch (e) {
    if (e instanceof BatasLajuError) return err('VALIDATION', e.message);
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    if (isUniqueViolation(e)) {
      return err('CONFLICT', 'Username atau email sudah dipakai. Coba username atau email lain.');
    }
    throw e;
  }

  if (hasil.kind === 'username-bentrok') {
    return err('CONFLICT', 'Username sudah dipakai. Coba username lain.');
  }
  if (hasil.kind === 'email-bentrok') {
    return err('CONFLICT', 'Email sudah terdaftar. Masuk atau minta tautan reset password.');
  }
  // JANGAN PERNAH mengklaim email terkirim bila provider mengembalikan tidak-ok.
  return ok({
    username,
    email,
    verifikasiTerkirim: hasil.terkirim,
    verifikasiBelumDikonfigurasi: !hasil.terkirim,
  });
}

// ============================================================
// pendaftaran.verifikasi — publik
// ============================================================
/** Mode notifikasi pendaftar baru ke Andri — mode lain (per-10, harian) slice berikutnya. */
export const MODE_NOTIFIKASI_PENDAFTAR = '1/1' as const;

export async function pendaftaranVerifikasi(body: Body): Promise<ApiEnvelope> {
  const token = typeof body.token === 'string' ? body.token : '';
  if (!token) {
    return err('VALIDATION', 'Tautan verifikasi tidak valid atau sudah kedaluwarsa. Minta tautan baru.');
  }
  type Hasil = { kind: 'tidak-valid' } | { kind: 'ok'; username: string };
  let hasil: Hasil;
  try {
    hasil = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      const pakai = await pakaiTokenEmail(client, token, 'verifikasi');
      if (!pakai) return { kind: 'tidak-valid' } as const;
      await client.query(
        'UPDATE akun SET email_terverifikasi = true WHERE username = $1',
        [pakai.username],
      );
      await auditTx(client, pakai.username, 'email_terverifikasi', pakai.username);
      return { kind: 'ok', username: pakai.username } as const;
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }
  if (hasil.kind === 'tidak-valid') {
    return err('VALIDATION', 'Tautan verifikasi tidak valid atau sudah kedaluwarsa. Minta tautan baru.');
  }
  const username = hasil.username;
  if (MODE_NOTIFIKASI_PENDAFTAR === '1/1') {
    try {
      const rowResult = await queryDb(
        'SELECT nama_tampilan, email, no_hp, dibuat_pada FROM akun WHERE username = $1',
        [username],
      );
      const row = rowResult.rows[0] as
        | { nama_tampilan: string | null; email: string | null; no_hp: string | null; dibuat_pada: Date | string }
        | undefined;
      if (row) {
        const jumlahResult = await queryDb(
          'SELECT COUNT(*)::int AS jumlah FROM wali_murid WHERE pemegang = $1',
          [username],
        );
        const jumlahAnak = Number(jumlahResult.rows[0]?.jumlah ?? 0);
        let status = 'gagal';
        if (!row.email) {
          status = 'belum_dikonfigurasi';
        } else {
          try {
            const kirim = await getEmailProvider().sendNotifikasiPendaftarBaru({
              username,
              nama: row.nama_tampilan || username,
              email: row.email,
              noHp: row.no_hp,
              jumlahAnak,
              waktuDaftar: row.dibuat_pada,
            });
            if (kirim.ok) {
              status = 'terkirim';
            } else if (kirim.error === EMAIL_PROVIDER_BELUM_DIKONFIGURASI) {
              status = 'belum_dikonfigurasi';
            } else {
              status = 'gagal';
            }
          } catch {
            status = 'gagal';
          }
        }
        await withTransaction(async (client) => {
          await auditTx(client, username, 'notifikasi_pendaftar', `notifikasi (${status})`);
        });
      }
    } catch {
      // Notifikasi best-effort: jangan pernah mengubah hasil verifikasi.
    }
  }
  return ok({ username });
}

// ============================================================
// pendaftaran.kirimUlang — publik
// ============================================================
export async function pendaftaranKirimUlang(body: Body): Promise<ApiEnvelope> {
  const email = normalizeEmail(body.email);
  const username = normalizeUsername(body.username);
  if (!email && !username) {
    return err('VALIDATION', 'Masukkan username atau email.');
  }
  if (email && !validEmail(email)) {
    return err('VALIDATION', 'Format email tidak valid.');
  }
  type Hasil =
    | { kind: 'tidak-ditemukan' }
    | { kind: 'sudah-terverifikasi'; username: string; email: string }
    | { kind: 'ok'; username: string; email: string; terkirim: boolean };
  let hasil: Hasil;
  try {
    hasil = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      const acc = email
        ? await client.query<AkunPendaftaranRow>(
            'SELECT username, email, nama_tampilan, email_terverifikasi FROM akun WHERE email = $1',
            [email],
          )
        : await client.query<AkunPendaftaranRow>(
            'SELECT username, email, nama_tampilan, email_terverifikasi FROM akun WHERE username = $1',
            [username],
          );
      if ((acc.rowCount ?? 0) === 0) return { kind: 'tidak-ditemukan' } as const;
      const row = acc.rows[0];
      if (!row.email) return { kind: 'tidak-ditemukan' } as const;
      if (row.email_terverifikasi) {
        return { kind: 'sudah-terverifikasi', username: row.username, email: row.email } as const;
      }
      await cekBatasLaju(
        client,
        `email:${row.email}`,
        'pendaftaran.kirimUlang',
        1,
        BATAS_LAJU.kirimUlangJedaDetik * 1000,
        'Tunggu 60 detik sebelum meminta tautan baru.',
      );
      await cekBatasLaju(
        client,
        `email:${row.email}`,
        'pendaftaran.kirimUlang',
        BATAS_LAJU.kirimUlangPerEmailPerHari,
        24 * 60 * 60 * 1000,
        'Batas kirim ulang hari ini sudah tercapai (5 kali). Coba lagi besok.',
      );
      const token = await buatTokenEmail(client, {
        username: row.username,
        email: row.email,
        tujuan: 'verifikasi',
      });
      let kirim: { ok: boolean; error?: string };
      try {
        kirim = await getEmailProvider().sendVerificationEmail({
          to: row.email,
          nama: row.nama_tampilan || row.username,
          tautan: buatTautanVerifikasi(token),
        });
      } catch {
        kirim = { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
      }
      const status = kirim.ok ? 'terkirim' : 'belum_dikonfigurasi';
      await auditTx(client, row.username, 'email_verifikasi_diminta', `${row.username} (${status})`);
      return { kind: 'ok', username: row.username, email: row.email, terkirim: kirim.ok } as const;
    });
  } catch (e) {
    if (e instanceof BatasLajuError) return err('VALIDATION', e.message);
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }
  if (hasil.kind === 'tidak-ditemukan') {
    return err('VALIDATION', 'Akun tidak ditemukan. Periksa kembali username atau email Anda.');
  }
  if (hasil.kind === 'sudah-terverifikasi') {
    return ok({
      username: hasil.username,
      email: hasil.email,
      verifikasiTerkirim: false,
      verifikasiBelumDikonfigurasi: false,
      sudahTerverifikasi: true,
    });
  }
  return ok({
    username: hasil.username,
    email: hasil.email,
    verifikasiTerkirim: hasil.terkirim,
    verifikasiBelumDikonfigurasi: !hasil.terkirim,
    sudahTerverifikasi: false,
  });
}

// ============================================================
// pendaftaran.gantiEmail — publik
// ============================================================
export async function pendaftaranGantiEmail(body: Body): Promise<ApiEnvelope> {
  const username = normalizeUsername(body.username);
  const password = body.password;
  const emailBaru = normalizeEmail(body.emailBaru);
  if (!username || typeof password !== 'string' || !password) {
    return err('VALIDATION', 'Username atau password salah.');
  }
  if (!validEmail(emailBaru)) {
    return err('VALIDATION', 'Format email baru tidak valid.');
  }
  type Hasil =
    | { kind: 'tidak-ditemukan' }
    | { kind: 'kredensial-salah' }
    | { kind: 'sudah-terverifikasi' }
    | { kind: 'email-bentrok' }
    | { kind: 'ok'; username: string; email: string; terkirim: boolean };
  let hasil: Hasil;
  try {
    hasil = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      const acc = await client.query<AkunPendaftaranRow>(
        'SELECT username, email, nama_tampilan, email_terverifikasi FROM akun WHERE username = $1',
        [username],
      );
      if ((acc.rowCount ?? 0) === 0) return { kind: 'tidak-ditemukan' } as const;
      const row = acc.rows[0];
      const hashRow = await client.query<{ password_hash: string; salt: string }>(
        'SELECT password_hash, salt FROM akun WHERE username = $1',
        [username],
      );
      const cocok = verifyPassword(password, hashRow.rows[0]);
      if (!cocok) return { kind: 'kredensial-salah' } as const;
      if (row.email_terverifikasi) return { kind: 'sudah-terverifikasi' } as const;
      if (row.email === emailBaru) {
        return { kind: 'email-bentrok' } as const;
      }
      if (await emailDipakai(client, emailBaru)) return { kind: 'email-bentrok' } as const;
      await client.query('UPDATE akun SET email = $1 WHERE username = $2', [emailBaru, username]);
      const token = await buatTokenEmail(client, {
        username,
        email: emailBaru,
        tujuan: 'verifikasi',
      });
      let kirim: { ok: boolean; error?: string };
      try {
        kirim = await getEmailProvider().sendVerificationEmail({
          to: emailBaru,
          nama: row.nama_tampilan || username,
          tautan: buatTautanVerifikasi(token),
        });
      } catch {
        kirim = { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
      }
      const status = kirim.ok ? 'terkirim' : 'belum_dikonfigurasi';
      await auditTx(client, username, 'email_diganti', `${username} (${status})`);
      return { kind: 'ok', username, email: emailBaru, terkirim: kirim.ok } as const;
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    if (isUniqueViolation(e)) {
      return err('CONFLICT', 'Email sudah terdaftar. Masuk atau minta tautan reset password.');
    }
    throw e;
  }
  if (hasil.kind === 'tidak-ditemukan' || hasil.kind === 'kredensial-salah') {
    // Sengaja VALIDATION (bukan UNAUTHORIZED): gasAction mengalihkan ke
    // /masuk/ untuk UNAUTHORIZED di luar auth.login, dan halaman verifikasi
    // ini tidak boleh mengalihkan pengguna. Pesan sama untuk kedua kasus
    // agar keberadaan akun tidak terungkap.
    return err('VALIDATION', 'Username atau password salah.');
  }
  if (hasil.kind === 'sudah-terverifikasi') {
    return err('VALIDATION', 'Email sudah terverifikasi; ganti email tidak bisa dilakukan di sini.');
  }
  if (hasil.kind === 'email-bentrok') {
    return err('CONFLICT', 'Email sudah terdaftar. Masuk atau minta tautan reset password.');
  }
  return ok({
    username: hasil.username,
    email: hasil.email,
    verifikasiTerkirim: hasil.terkirim,
    verifikasiBelumDikonfigurasi: !hasil.terkirim,
  });
}

// ============================================================
// pendaftaran.mintaBantuan — publik
// ============================================================
export async function pendaftaranMintaBantuan(body: Body): Promise<ApiEnvelope> {
  const email = normalizeEmail(body.email);
  const username = normalizeUsername(body.username);
  const pesan = typeof body.pesan === 'string' ? body.pesan.trim() : '';
  if (!validEmail(email)) {
    return err('VALIDATION', 'Format email tidak valid.');
  }
  try {
    await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      await cekBatasLaju(
        client,
        kunciIp(body),
        'pendaftaran.mintaBantuan',
        BATAS_LAJU.mintaBantuanPerIpPerJam,
        60 * 60 * 1000,
        'Terlalu banyak permintaan. Coba lagi nanti.',
      );
      await client.query(
        `INSERT INTO permintaan_verifikasi_manual (username, email, pesan, status, dibuat_pada)
         VALUES ($1, $2, $3, 'menunggu', NOW())`,
        [username === '' ? null : username, email, pesan === '' ? null : pesan],
      );
      await auditTx(client, username === '' ? email : username, 'verifikasi_manual_diminta', email);
    });
  } catch (e) {
    if (e instanceof BatasLajuError) return err('VALIDATION', e.message);
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }
  return ok({});
}

// ============================================================
// anak.buat — wali membuat akun anak (peran orang_tua)
// ============================================================
export async function anakBuat(body: Body, ctx?: AuthContext | { token?: unknown }): Promise<ApiEnvelope> {
  const token = (ctx as { token?: unknown } | undefined)?.token ?? body.token;
  const auth = await requireAuth({ ...body, token }, ['orang_tua']);
  if (!auth.ok) return err(auth.code, auth.message);
  const wali = auth.ctx.session.username;

  const username = normalizeUsername(body.username);
  const password = body.password;
  const jenjang = typeof body.jenjang === 'string' ? body.jenjang.trim().toUpperCase() : '';
  const namaTampilan = typeof body.nama_tampilan === 'string' ? body.nama_tampilan.trim() : '';
  if (!validUsernameForRole(username, 'murid')) {
    return err('VALIDATION', 'Username murid harus 4–24 karakter (huruf/angka/spasi/titik/underscore/dash).');
  }
  if (!validPasswordForRole(password, 'murid', username)) {
    return err(
      'VALIDATION',
      'Password minimal 6 karakter, harus ada angka, huruf, dan simbol, tanpa spasi. Tidak ada batas maksimal. Contoh: Kucing-2026!',
    );
  }
  if (!(JENJANG_VALID as readonly string[]).includes(jenjang)) {
    return err('VALIDATION', 'Jenjang harus salah satu dari K1–K6.');
  }
  if (!validNamaTampilan(namaTampilan)) {
    return err('VALIDATION', 'Nama tampilan wajib diisi.');
  }

  try {
    await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      if (await usernameDipakai(client, username)) {
        throw new Error('__USERNAME_BENTROK__');
      }
      const hash = hashPasswordBaru(password as string);
      await client.query(
        `INSERT INTO akun (username, peran, password_hash, salt, hash_ver, gagal_beruntun,
          terkunci_sampai, dibuat_oleh, dibuat_pada, nama_tampilan, jenjang)
         VALUES ($1, 'murid', $2, '', 'bcrypt-10', 0, NULL, $3, NOW(), $4, $5)`,
        [username, hash, wali, namaTampilan, jenjang],
      );
      await client.query(
        `INSERT INTO wali_murid (pemegang, murid, peran_pemegang, dibuat_oleh, dibuat_pada)
         VALUES ($1, $2, 'orang_tua', $1, NOW())`,
        [wali, username],
      );
      await client.query(
        `INSERT INTO catatan_persetujuan (pemegang, murid, versi_kebijakan, tujuan, disetujui_pada)
         VALUES ($1, $2, $3, $4::jsonb, NOW())`,
        [wali, username, VERSI_KEBIJAKAN, JSON.stringify([...TUJUAN_PERSETUJUAN])],
      );
      await auditTx(client, wali, 'anak_dibuat', `${wali} -> ${username} (${jenjang})`);
    });
  } catch (e) {
    if (e instanceof Error && e.message === '__USERNAME_BENTROK__') {
      return err('CONFLICT', 'Username sudah dipakai. Coba username lain.');
    }
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    if (isUniqueViolation(e)) {
      return err('CONFLICT', 'Username sudah dipakai. Coba username lain.');
    }
    throw e;
  }
  return ok({ username, jenjang });
}

// ============================================================
// anak.ubahJenjang — wali mengubah jenjang anaknya (tercatat audit);
// pemilik_admin semua murid, boleh melepas kunci (jenjang null).
// Keputusan Andri 12 Des 2026 (pop-up C).
// ============================================================
export async function anakUbahJenjang(body: Body, ctx?: AuthContext | { token?: unknown }): Promise<ApiEnvelope> {
  const token = (ctx as { token?: unknown } | undefined)?.token ?? body.token;
  const auth = await requireAuth({ ...body, token }, ['orang_tua', 'pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);
  const pelaku = auth.ctx.session.username;
  const peranPelaku = auth.ctx.session.peran;

  const username = normalizeUsername(body.username);
  const jenjangBaru =
    body.jenjang === null
      ? null
      : typeof body.jenjang === 'string'
        ? body.jenjang.trim().toUpperCase()
        : '';
  if (jenjangBaru !== null && !(JENJANG_VALID as readonly string[]).includes(jenjangBaru)) {
    return err('VALIDATION', 'Jenjang harus salah satu dari K1–K6.');
  }
  if (jenjangBaru === null && peranPelaku !== 'pemilik_admin') {
    return err('FORBIDDEN', 'Hanya admin yang bisa melepas kunci jenjang.');
  }

  try {
    const hasil = await withTransaction(async (client) => {
      const res = await client.query(
        'SELECT peran, jenjang FROM akun WHERE username = $1 FOR UPDATE',
        [username],
      );
      const akun = res.rows[0] as { peran: string; jenjang: string | null } | undefined;
      if (!akun || akun.peran !== 'murid') return 'tidak-ada' as const;
      if (peranPelaku === 'orang_tua') {
        const rel = await client.query(
          `SELECT 1 FROM wali_murid
            WHERE pemegang = $1 AND murid = $2 AND peran_pemegang = 'orang_tua'`,
          [pelaku, username],
        );
        if (rel.rowCount === 0) return 'bukan-anaknya' as const;
      }
      await client.query('UPDATE akun SET jenjang = $2 WHERE username = $1', [
        username,
        jenjangBaru,
      ]);
      await auditTx(
        client,
        pelaku,
        'jenjang_diubah',
        `${username}: ${akun.jenjang ?? '(bebas)'} -> ${jenjangBaru ?? '(bebas)'}`,
      );
      return 'ok' as const;
    });
    if (hasil === 'tidak-ada') return err('VALIDATION', 'Akun anak tidak ditemukan.');
    if (hasil === 'bukan-anaknya') {
      return err('FORBIDDEN', 'Anak ini tidak terhubung dengan akun wali Anda.');
    }
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }
  return ok({ username, jenjang: jenjangBaru });
}

// ============================================================
// Router untuk mempermudah pemetaan aksi -> handler
// ============================================================
export const pendaftaranHandlers = {
  'pendaftaran.cekUsername': pendaftaranCekUsername,
  'pendaftaran.cekEmail': pendaftaranCekEmail,
  'pendaftaran.daftar': pendaftaranDaftar,
  'pendaftaran.verifikasi': pendaftaranVerifikasi,
  'pendaftaran.kirimUlang': pendaftaranKirimUlang,
  'pendaftaran.gantiEmail': pendaftaranGantiEmail,
  'pendaftaran.mintaBantuan': pendaftaranMintaBantuan,
  'anak.buat': anakBuat,
  'anak.ubahJenjang': anakUbahJenjang,
} as const;

export type PendaftaranAction = keyof typeof pendaftaranHandlers;
