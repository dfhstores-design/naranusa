// Handler autentikasi & akun — port 1:1 dari GAS v13.6.2
// (actLogin_, actLogout_, actResetPassword_, actMeGet_, actMeSetKarakter_,
//  actMeSetNamaTampilan_, actAkunSetNamaTampilan_).
//
// Ditulis langsung oleh Muse (mission control) setelah 3 percobaan eksekutor
// gagal verifikasi (skema salah, peran salah, kripto tanpa pepper).
// Perilaku, pesan error, dan nama audit mengikuti GAS persis.
// Peran yang valid: 'murid' | 'orang_tua' | 'guru' | 'pemilik_admin'.
// Kolom akun: username, peran, password_hash, salt, hash_ver, gagal_beruntun,
// terkunci_sampai, dibuat_oleh, dibuat_pada, nama_tampilan, karakter.

import type { PoolClient } from 'pg';
import {
  type AuthContext,
  type Peran,
  bacaAksesJenjang,
  catatAudit,
  createSession,
  deleteSession,
  generateToken,
  getAkun,
  hashPasswordBaru,
  hashToken,
  requireAuth,
  verifyPassword,
  withTransaction,
} from '../auth.ts';
import { err, ok, type ApiEnvelope } from '../errors.ts';
import {
  EMAIL_PROVIDER_BELUM_DIKONFIGURASI,
  buatTautanReset,
  getEmailProvider,
} from '../email.ts';

type Body = Record<string, unknown>;

/** Bentuk ctx yang diterima handler: AuthContext ter-resolve, atau cukup { token }. */
type CtxInput = AuthContext | { token?: unknown };

const LOGIN_FAIL_MSG = 'Username atau password salah.';
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

const KARAKTER_VALID = ['nara', 'nusa', 'sari', 'bima', 'dita', 'rafi', 'lina', 'wayan'];

export function normalizeUsername(u: unknown): string {
  if (typeof u !== 'string') return '';
  return u.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function validUsername(u: string): boolean {
  if (!u || u.length < 3 || u.length > 32) return false;
  return /^[a-z0-9][a-z0-9 ._\-]{2,31}$/.test(u);
}

export function validUsernameForRole(u: string, peran: string): boolean {
  if (peran === 'murid') {
    if (!u || u.length < 4 || u.length > 24) return false;
    return /^[a-z0-9][a-z0-9 ._\-]{3,23}$/.test(u);
  }
  return validUsername(u);
}

/** Panjang MINIMAL password per peran. Tidak ada batas maksimal. (Slice 2A, C1) */
export function passwordLenForRole(role: string): number {
  return role === 'murid' ? 6 : 8;
}

/**
 * Aturan password Slice 2A (C1): minimal 6 (murid) / 8 (wali) karakter,
 * TANPA batas maksimal, harus ada angka + huruf + simbol, tanpa spasi.
 * Aturan lama yang tetap: tolak password umum, semua karakter sama,
 * digit/huruf berurutan naik/turun, dan sama dengan username.
 */
export function validPasswordForRole(pw: unknown, role: string, username?: string): boolean {
  if (typeof pw !== 'string') return false;
  if (pw.length < passwordLenForRole(role)) return false;
  if (/\s/.test(pw)) return false;
  if (!/[0-9]/.test(pw)) return false;
  if (!/[A-Za-z]/.test(pw)) return false;
  if (!/[^A-Za-z0-9\s]/.test(pw)) return false;
  const lower = pw.toLowerCase();
  const common = [
    '123456', '654321', '111111', '000000', '123123', 'abc123', 'qwerty', 'password',
    '12345678', '87654321', '11111111', '00000000', '12312312', 'abc12345', 'qwertyui',
  ];
  for (const c of common) if (lower === c) return false;
  let allSame = true;
  for (let s = 1; s < pw.length; s++) {
    if (pw.charAt(s) !== pw.charAt(0)) { allSame = false; break; }
  }
  if (allSame) return false;
  const allDigits = /^[0-9]+$/.test(pw);
  const allLetters = /^[a-zA-Z]+$/.test(pw);
  if (allDigits) {
    let incD = true, decD = true;
    for (let d = 1; d < pw.length; d++) {
      const prevD = pw.charCodeAt(d - 1);
      const curD = pw.charCodeAt(d);
      if (curD !== prevD + 1) incD = false;
      if (curD !== prevD - 1) decD = false;
    }
    if (incD || decD) return false;
  }
  if (allLetters) {
    let incL = true, decL = true;
    for (let l = 1; l < pw.length; l++) {
      const prevL = lower.charCodeAt(l - 1);
      const curL = lower.charCodeAt(l);
      if (curL !== prevL + 1) incL = false;
      if (curL !== prevL - 1) decL = false;
    }
    if (incL || decL) return false;
  }
  if (typeof username === 'string' && username !== '' && lower === username.toLowerCase()) return false;
  return true;
}

/** Pesan aturan password lengkap untuk peran yang bersangkutan. (Slice 2A, C1) */
export function passwordRuleMessage(role: string): string {
  const min = passwordLenForRole(role);
  return `Password minimal ${min} karakter, harus ada angka, huruf, dan simbol, tanpa spasi. Tidak ada batas maksimal. Contoh: Kucing-2026!`;
}

export function normalizeEmail(email: unknown): string {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase();
}

export function validEmail(email: unknown): boolean {
  const e = normalizeEmail(email);
  if (e.length < 5 || e.length > 254) return false;
  if (/\s/.test(e)) return false;
  const parts = e.split('@');
  if (parts.length !== 2) return false;
  const [lokal, domain] = parts;
  if (lokal.length < 1 || lokal.length > 64) return false;
  if (lokal.includes('..')) return false;
  if (!domain.includes('.')) return false;
  if (domain.startsWith('.') || domain.endsWith('.')) return false;
  if (domain.includes('..')) return false;
  return true;
}

/** Nama tampilan: minimal 1 karakter setelah trim, TANPA batas maksimal. (Slice 2A, C1) */
export function validNamaTampilan(nama: unknown): boolean {
  if (typeof nama !== 'string') return false;
  return nama.trim().length >= 1;
}

interface AkunRow {
  username: string;
  peran: Peran;
  password_hash: string;
  salt: string;
  hash_ver: string | null;
  gagal_beruntun: number;
  terkunci_sampai: Date | string | null;
  dibuat_oleh: string | null;
  dibuat_pada: Date | string | null;
  nama_tampilan: string | null;
  karakter: string | null;
  email: string | null;
  email_terverifikasi: boolean | null;
}

const AKUN_COLS =
  'username, peran, password_hash, salt, hash_ver, gagal_beruntun, ' +
  'terkunci_sampai, dibuat_oleh, dibuat_pada, nama_tampilan, karakter, ' +
  'email, email_terverifikasi';

async function getAccountForUpdate(client: PoolClient, username: string): Promise<AkunRow | null> {
  const res = await client.query<AkunRow>(
    `SELECT ${AKUN_COLS} FROM akun WHERE username = $1 FOR UPDATE`,
    [username],
  );
  if (res.rowCount === 0) return null;
  const a = res.rows[0];
  return { ...a, gagal_beruntun: Number(a.gagal_beruntun) || 0 };
}

type AkunUpdate = Partial<
  Pick<
    AkunRow,
    | 'password_hash'
    | 'salt'
    | 'hash_ver'
    | 'gagal_beruntun'
    | 'terkunci_sampai'
    | 'nama_tampilan'
    | 'karakter'
  >
>;

async function saveAccountFields(client: PoolClient, username: string, fields: AkunUpdate): Promise<void> {
  const keys = Object.keys(fields) as (keyof AkunUpdate)[];
  if (keys.length === 0) return;
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
  const params: unknown[] = [username, ...keys.map((k) => fields[k])];
  await client.query(`UPDATE akun SET ${sets} WHERE username = $1`, params);
}

export async function waliPunyaMurid(client: PoolClient, pemegang: string, murid: string): Promise<boolean> {
  const res = await client.query(
    'SELECT 1 FROM wali_murid WHERE pemegang = $1 AND murid = $2 LIMIT 1',
    [pemegang, murid],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function auditTx(client: PoolClient, pelaku: string, aksi: string, rincian: string): Promise<void> {
  await client.query(
    'INSERT INTO audit (waktu, pelaku, aksi, rincian) VALUES (NOW(), $1, $2, $3::jsonb)',
    [pelaku, aksi, JSON.stringify(rincian)],
  );
}

export function isBusyError(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code;
  return code === '55P03';
}

async function requireAuthOrErr(
  body: Body,
  allowedRoles: Peran[] | null,
): Promise<{ ok: true; ctx: AuthContext } | { ok: false; res: ReturnType<typeof err> }> {
  const r = await requireAuth(body, allowedRoles);
  if (!r.ok) return { ok: false, res: err(r.code, r.message) };
  return { ok: true, ctx: r.ctx };
}

/**
 * Normalisasi ctx: pemanggil boleh memberi AuthContext yang sudah ter-resolve,
 * atau cukup { token } (dipakai tes), atau tidak memberi ctx sama sekali
 * (route: token dibaca dari body). Bila ctx hanya berisi token, token itu
 * di-resolve dulu lewat requireAuth — jangan pernah memakai ctx.session
 * sebelum resolve, karena { token } tidak punya .session.
 */
async function resolveCtx(
  body: Body,
  ctx: CtxInput | undefined,
  allowedRoles: Peran[] | null,
): Promise<{ ok: true; ctx: AuthContext } | { ok: false; res: ReturnType<typeof err> }> {
  if (ctx && (ctx as AuthContext).session) return { ok: true, ctx: ctx as AuthContext };
  const token = (ctx as { token?: unknown } | undefined)?.token ?? body.token;
  return requireAuthOrErr({ ...body, token }, allowedRoles);
}

/**
 * Aturan target untuk me.setKarakter / me.setNamaTampilan (sama persis GAS).
 * `label` = 'karakter' | 'nama tampilan' untuk pesan FORBIDDEN.
 */
function resolveTarget(
  peran: Peran,
  selfUsername: string,
  body: Body,
  label: string,
): { target: string } | { error: ReturnType<typeof err> } {
  if (peran === 'pemilik_admin') {
    return { target: body.username ? normalizeUsername(body.username) : selfUsername };
  }
  if (peran === 'murid') {
    if (body.username && normalizeUsername(body.username) !== selfUsername) {
      return { error: err('FORBIDDEN', `Anda hanya boleh mengubah ${label} sendiri.`) };
    }
    return { target: selfUsername };
  }
  if (peran === 'orang_tua' || peran === 'guru') {
    const target = body.username ? normalizeUsername(body.username) : selfUsername;
    return { target };
  }
  return { error: err('FORBIDDEN', 'Peran Anda tidak boleh melakukan ini.') };
}

// ============================================================
// auth.login — sama persis actLogin_
// ============================================================
export async function authLogin(body: Body): Promise<ApiEnvelope> {
  const username = normalizeUsername(body.username);
  const password = body.password;
  if (!username || typeof password !== 'string') {
    return err('VALIDATION', LOGIN_FAIL_MSG);
  }

  type Outcome =
    | { kind: 'unknown' }
    | { kind: 'locked' }
    | { kind: 'wrong'; fails: number }
    | { kind: 'belum-terverifikasi' }
    | { kind: 'ok'; username: string; peran: Peran };
  let outcome: Outcome;
  try {
    outcome = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      const acc = await getAccountForUpdate(client, username);
      if (!acc) return { kind: 'unknown' } as const;

      const lockMs = acc.terkunci_sampai ? new Date(String(acc.terkunci_sampai)).getTime() : 0;
      if (!isNaN(lockMs) && lockMs > Date.now()) {
        return { kind: 'locked' } as const;
      }

      const cocok = verifyPassword(password, acc);
      if (!cocok) {
        const fails = acc.gagal_beruntun + 1;
        await saveAccountFields(client, username, {
          gagal_beruntun: fails,
          terkunci_sampai: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000) : null,
        });
        return { kind: 'wrong', fails } as const;
      }

      // Slice 2A (C5): akun wali yang emailnya belum terverifikasi tidak
      // boleh masuk — tanpa sesi. Akun lama (email NULL) tidak kena aturan ini.
      if (acc.email !== null && acc.email !== '' && !acc.email_terverifikasi) {
        return { kind: 'belum-terverifikasi' } as const;
      }

      // Sukses: reset penghitung + migrasi transparan legacy -> bcrypt.
      let hashSimpan = acc.password_hash;
      let saltSimpan = acc.salt;
      if (!String(acc.password_hash).startsWith('$2')) {
        try {
          hashSimpan = hashPasswordBaru(password);
          saltSimpan = '';
        } catch {
          hashSimpan = acc.password_hash;
          saltSimpan = acc.salt;
        }
      }
      await saveAccountFields(client, username, {
        password_hash: hashSimpan,
        salt: saltSimpan,
        gagal_beruntun: 0,
        terkunci_sampai: null,
      });
      return { kind: 'ok', username: acc.username, peran: acc.peran } as const;
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }

  if (outcome.kind === 'unknown') {
    return err('UNAUTHORIZED', LOGIN_FAIL_MSG);
  }
  if (outcome.kind === 'locked') {
    await catatAudit(username, 'login_gagal', 'akun terkunci');
    return err('UNAUTHORIZED', LOGIN_FAIL_MSG);
  }
  if (outcome.kind === 'wrong') {
    if (outcome.fails >= MAX_FAILS) {
      await catatAudit(username, 'akun_terkunci', `5x gagal beruntun, kunci ${LOCK_MINUTES} menit`);
    } else {
      await catatAudit(username, 'login_gagal', `password salah (${outcome.fails}/${MAX_FAILS})`);
    }
    return err('UNAUTHORIZED', LOGIN_FAIL_MSG);
  }
  if (outcome.kind === 'belum-terverifikasi') {
    await catatAudit(username, 'login_gagal', 'email belum terverifikasi');
    return err('UNAUTHORIZED', 'Email belum terverifikasi. Cek email Anda atau minta tautan baru.');
  }
  const token = await createSession(outcome.username);
  await catatAudit(outcome.username, 'login_ok', `peran ${outcome.peran}`);
  return ok({ token, username: outcome.username, peran: outcome.peran });
}

// ============================================================
// auth.logout — sama persis actLogout_
// ============================================================
export async function authLogout(body: Body, ctx?: AuthContext): Promise<ApiEnvelope> {
  const rc = await resolveCtx(body, ctx as CtxInput, null);
  if (!rc.ok) return rc.res;
  ctx = rc.ctx;
  await deleteSession(ctx.token);
  await catatAudit(ctx.session.username, 'logout', '');
  return ok({});
}

// ============================================================
// auth.resetPassword — sama persis actResetPassword_
// ============================================================
export async function authResetPassword(body: Body, ctx?: AuthContext): Promise<ApiEnvelope> {
  const rc = await resolveCtx(body, ctx as CtxInput, null);
  if (!rc.ok) return rc.res;
  ctx = rc.ctx;
  const target = normalizeUsername(body.username);
  const newPw = body.password;
  if (!validUsername(target)) {
    return err('VALIDATION', 'Username target tidak valid.');
  }
  const bolehPemilik = ctx.session.peran === 'pemilik_admin';
  const selfUsername = ctx.session.username;

  type Outcome =
    | { kind: 'notfound' }
    | { kind: 'forbidden' }
    | { kind: 'badpassword'; peran: Peran }
    | { kind: 'ok' };
  let outcome: Outcome;
  try {
    outcome = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      const acc = await getAccountForUpdate(client, target);
      if (!acc) return { kind: 'notfound' } as const;
      if (!bolehPemilik) {
        const bolehPemegang =
          acc.peran === 'murid' && (await waliPunyaMurid(client, selfUsername, target));
        if (!bolehPemegang) return { kind: 'forbidden' } as const;
      }
      if (!validPasswordForRole(newPw, acc.peran, target)) {
        return { kind: 'badpassword', peran: acc.peran } as const;
      }
      // validPasswordForRole di atas sudah memastikan newPw string.
      const hash = hashPasswordBaru(newPw as string);
      await saveAccountFields(client, target, {
        password_hash: hash,
        salt: '',
        gagal_beruntun: 0,
        terkunci_sampai: null,
      });
      await client.query('DELETE FROM sesi WHERE username = $1', [target]);
      await auditTx(client, selfUsername, 'reset_password', `target ${target} (${acc.peran})`);
      return { kind: 'ok' } as const;
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }

  if (outcome.kind === 'notfound') {
    if (!bolehPemilik) return err('FORBIDDEN', 'Anda tidak berwenang mereset password ini.');
    return err('NOT_FOUND', 'Akun tidak ditemukan.');
  }
  if (outcome.kind === 'forbidden') {
    return err('FORBIDDEN', 'Anda tidak berwenang mereset password ini.');
  }
  if (outcome.kind === 'badpassword') {
    return err('VALIDATION', passwordRuleMessage(outcome.peran));
  }
  return ok({ username: target });
}

// ============================================================
// me.get — sama persis actMeGet_
// ============================================================
export async function meGet(body: Body, ctx?: AuthContext): Promise<ApiEnvelope> {
  const rc = await resolveCtx(body, ctx as CtxInput, null);
  if (!rc.ok) return rc.res;
  ctx = rc.ctx;
  const acc = await getAkun(ctx.session.username);
  const namaTampilan =
    acc && acc.nama_tampilan ? String(acc.nama_tampilan) : ctx.session.username;
  const karakter = acc && acc.karakter ? String(acc.karakter) : 'nara';
  return ok({
    username: ctx.session.username,
    peran: ctx.session.peran,
    nama_tampilan: namaTampilan,
    karakter,
    ...(await bacaAksesJenjang(ctx.session.username)),
  });
}

// ============================================================
// me.setKarakter — sama persis actMeSetKarakter_
// (Catatan: cek pemetaan dilakukan di dalam transaksi, setelah validasi
// karakter — GAS mengecek pemetaan sebelum validasi; selisih hanya muncul
// bila kedua input salah sekaligus, dan pesan yang keluar tetap salah satu
// dari dua pesan GAS yang benar.)
// ============================================================
export async function meSetKarakter(body: Body, ctx?: AuthContext): Promise<ApiEnvelope> {
  const rc = await resolveCtx(body, ctx as CtxInput, null);
  if (!rc.ok) return rc.res;
  ctx = rc.ctx;
  const peran = ctx.session.peran;
  const selfUsername = ctx.session.username;
  const rt = resolveTarget(peran, selfUsername, body, 'karakter');
  if ('error' in rt) return rt.error;
  const target = rt.target;

  const karakter = typeof body.karakter === 'string' ? body.karakter.trim().toLowerCase() : '';
  if (!KARAKTER_VALID.includes(karakter)) {
    return err('VALIDATION', 'karakter harus salah satu dari: ' + KARAKTER_VALID.join(', ') + '.');
  }

  type Outcome =
    | { kind: 'notfound' }
    | { kind: 'forbidden-mapping' }
    | { kind: 'forbidden-not-murid' }
    | { kind: 'ok' };
  let outcome: Outcome;
  try {
    outcome = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      if (
        (peran === 'orang_tua' || peran === 'guru') &&
        target !== selfUsername &&
        !(await waliPunyaMurid(client, selfUsername, target))
      ) {
        return { kind: 'forbidden-mapping' } as const;
      }
      const acc = await getAccountForUpdate(client, target);
      if (!acc) return { kind: 'notfound' } as const;
      if (
        (peran === 'orang_tua' || peran === 'guru') &&
        target !== selfUsername &&
        acc.peran !== 'murid'
      ) {
        return { kind: 'forbidden-not-murid' } as const;
      }
      await saveAccountFields(client, target, { karakter });
      await auditTx(client, selfUsername, 'karakter_diubah', `${target} -> ${karakter}`);
      return { kind: 'ok' } as const;
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }

  if (outcome.kind === 'notfound') return err('NOT_FOUND', 'Akun tidak ditemukan.');
  if (outcome.kind === 'forbidden-mapping') {
    return err('FORBIDDEN', 'Anda hanya boleh mengubah karakter murid yang terpetakan ke Anda.');
  }
  if (outcome.kind === 'forbidden-not-murid') {
    return err('FORBIDDEN', 'Target bukan murid.');
  }
  return ok({ karakter });
}

// ============================================================
// me.setNamaTampilan — sama persis actMeSetNamaTampilan_
// ============================================================
export async function meSetNamaTampilan(body: Body, ctx?: AuthContext): Promise<ApiEnvelope> {
  const rc = await resolveCtx(body, ctx as CtxInput, null);
  if (!rc.ok) return rc.res;
  ctx = rc.ctx;
  const peran = ctx.session.peran;
  const selfUsername = ctx.session.username;
  const rt = resolveTarget(peran, selfUsername, body, 'nama tampilan');
  if ('error' in rt) return rt.error;
  const target = rt.target;

  if (!validNamaTampilan(body.nama_tampilan)) {
    return err('VALIDATION', 'Nama tampilan wajib diisi (tanpa batas maksimal karakter).');
  }
  const nama = (body.nama_tampilan as string).trim();

  type Outcome =
    | { kind: 'notfound' }
    | { kind: 'forbidden-mapping' }
    | { kind: 'forbidden-not-murid' }
    | { kind: 'ok' };
  let outcome: Outcome;
  try {
    outcome = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      if (
        (peran === 'orang_tua' || peran === 'guru') &&
        target !== selfUsername &&
        !(await waliPunyaMurid(client, selfUsername, target))
      ) {
        return { kind: 'forbidden-mapping' } as const;
      }
      const acc = await getAccountForUpdate(client, target);
      if (!acc) return { kind: 'notfound' } as const;
      if (
        (peran === 'orang_tua' || peran === 'guru') &&
        target !== selfUsername &&
        acc.peran !== 'murid'
      ) {
        return { kind: 'forbidden-not-murid' } as const;
      }
      await saveAccountFields(client, target, { nama_tampilan: nama });
      await auditTx(client, selfUsername, 'nama_tampilan_diubah', `${target} -> "${nama}"`);
      return { kind: 'ok' } as const;
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }

  if (outcome.kind === 'notfound') return err('NOT_FOUND', 'Akun tidak ditemukan.');
  if (outcome.kind === 'forbidden-mapping') {
    return err('FORBIDDEN', 'Anda hanya boleh mengubah nama tampilan murid yang terpetakan ke Anda.');
  }
  if (outcome.kind === 'forbidden-not-murid') {
    return err('FORBIDDEN', 'Target bukan murid.');
  }
  return ok({ username: target, nama_tampilan: nama });
}

// ============================================================
// akun.setNamaTampilan — sama persis actAkunSetNamaTampilan_
// ============================================================
export async function akunSetNamaTampilan(body: Body, ctx?: AuthContext): Promise<ApiEnvelope> {
  const rc = await resolveCtx(body, ctx as CtxInput, ['pemilik_admin', 'orang_tua']);
  if (!rc.ok) return rc.res;
  ctx = rc.ctx;
  const peran = ctx.session.peran;
  const selfUsername = ctx.session.username;
  const target = normalizeUsername(body.username);
  if (!target) return err('VALIDATION', 'username wajib diisi.');
  if (!validNamaTampilan(body.nama_tampilan)) {
    return err('VALIDATION', 'Nama tampilan wajib diisi (tanpa batas maksimal karakter).');
  }
  const nama = (body.nama_tampilan as string).trim();

  type Outcome =
    | { kind: 'notfound' }
    | { kind: 'forbidden-mapping' }
    | { kind: 'forbidden-not-murid' }
    | { kind: 'ok' };
  let outcome: Outcome;
  try {
    outcome = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      if (peran === 'orang_tua' && !(await waliPunyaMurid(client, selfUsername, target))) {
        return { kind: 'forbidden-mapping' } as const;
      }
      const acc = await getAccountForUpdate(client, target);
      if (!acc) return { kind: 'notfound' } as const;
      if (peran === 'orang_tua' && acc.peran !== 'murid') {
        return { kind: 'forbidden-not-murid' } as const;
      }
      await saveAccountFields(client, target, { nama_tampilan: nama });
      await auditTx(client, selfUsername, 'nama_tampilan_diubah', `${target} -> "${nama}"`);
      return { kind: 'ok' } as const;
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }

  if (outcome.kind === 'notfound') return err('NOT_FOUND', 'Akun tidak ditemukan.');
  if (outcome.kind === 'forbidden-mapping') {
    return err('FORBIDDEN', 'Anda hanya boleh mengubah nama tampilan murid yang terpetakan ke Anda.');
  }
  if (outcome.kind === 'forbidden-not-murid') {
    return err('FORBIDDEN', 'Anda hanya boleh mengubah nama tampilan murid.');
  }
  return ok({ username: target, nama_tampilan: nama });
}

// ============================================================
// Slice 2A: rate limit + token email + reset via token
// ============================================================

/** Dilempar cekBatasLaju bila jumlah pemakaian dalam jendela sudah mencapai batas. */
export class BatasLajuError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BatasLajuError';
  }
}

/**
 * Rate limit berbasis tabel batas_laju. Hitung baris (kunci, aksi) dalam
 * jendela; bila jumlah >= maks, lempar BatasLajuError(pesan); bila belum,
 * INSERT satu baris dan kembalikan. Dipanggil di DALAM transaksi pemakai.
 */
export async function cekBatasLaju(
  client: PoolClient,
  kunci: string,
  aksi: string,
  maks: number,
  jendelaMs: number,
  pesan: string,
): Promise<void> {
  const sejak = new Date(Date.now() - jendelaMs);
  const res = await client.query<{ jumlah: string }>(
    'SELECT COUNT(*)::text AS jumlah FROM batas_laju WHERE kunci = $1 AND aksi = $2 AND dibuat_pada > $3',
    [kunci, aksi, sejak],
  );
  const jumlah = Number(res.rows[0]?.jumlah ?? 0);
  if (jumlah >= maks) throw new BatasLajuError(pesan);
  await client.query(
    'INSERT INTO batas_laju (kunci, aksi, dibuat_pada) VALUES ($1, $2, NOW())',
    [kunci, aksi],
  );
}

/**
 * Buat token email baru (tujuan 'verifikasi' | 'reset_password'):
 * invalidasi token lama yang belum dipakai untuk (username, tujuan),
 * INSERT token baru (token_hash = hashToken, berlaku 1 jam).
 * Mengembalikan token PLAINTEXT — hanya sekali ini; jangan simpan atau
 * catat plaintext di mana pun.
 */
export async function buatTokenEmail(
  client: PoolClient,
  p: { username: string; email: string; tujuan: 'verifikasi' | 'reset_password' },
): Promise<string> {
  const token = generateToken();
  const tokenHash = hashToken(token);
  await client.query(
    'UPDATE token_email SET dipakai_pada = NOW() WHERE username = $1 AND tujuan = $2 AND dipakai_pada IS NULL',
    [p.username, p.tujuan],
  );
  await client.query(
    "INSERT INTO token_email (username, email, tujuan, token_hash, berlaku_sampai, dibuat_pada) " +
      "VALUES ($1, $2, $3, $4, NOW() + INTERVAL '1 hour', NOW())",
    [p.username, p.email, p.tujuan, tokenHash],
  );
  return token;
}

/**
 * Validasi + pakai token: hash token kiriman, cari baris token_email dengan
 * tujuan yang sama, dipakai_pada IS NULL, berlaku_sampai > NOW().
 * Bila ketemu: set dipakai_pada = NOW() dan kembalikan { username, email }.
 * Bila tidak ketemu: kembalikan null.
 */
export async function pakaiTokenEmail(
  client: PoolClient,
  token: string,
  tujuan: 'verifikasi' | 'reset_password',
): Promise<{ username: string; email: string } | null> {
  if (!token || typeof token !== 'string') return null;
  const tokenHash = hashToken(token);
  const res = await client.query<{ id: string; username: string; email: string }>(
    'SELECT id, username, email FROM token_email ' +
      'WHERE token_hash = $1 AND tujuan = $2 AND dipakai_pada IS NULL AND berlaku_sampai > NOW() ' +
      'ORDER BY dibuat_pada DESC LIMIT 1',
    [tokenHash, tujuan],
  );
  if ((res.rowCount ?? 0) === 0) return null;
  const row = res.rows[0];
  await client.query('UPDATE token_email SET dipakai_pada = NOW() WHERE id = $1', [row.id]);
  return { username: row.username, email: row.email };
}

// ============================================================
// auth.mintaReset — publik, tanpa login (Slice 2A)
// ============================================================
export async function authMintaReset(body: Body): Promise<ApiEnvelope> {
  const emailRaw = typeof body.email === 'string' ? body.email : '';
  const usernameRaw = typeof body.username === 'string' ? body.username : '';
  const email = normalizeEmail(emailRaw);
  const username = normalizeUsername(usernameRaw);
  if (!email && !username) {
    return err('VALIDATION', 'Masukkan email atau username.');
  }
  if (email && !validEmail(email)) {
    return err('VALIDATION', 'Format email tidak valid.');
  }

  const kunci = email ? `email:${email}` : `username:${username}`;
  let terkirim = false;
  try {
    terkirim = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      await cekBatasLaju(client, kunci, 'auth.mintaReset', 5, 60 * 60 * 1000, 'Terlalu banyak permintaan reset. Coba lagi nanti.');

      const acc = email
        ? await client.query<{ username: string; email: string | null; nama_tampilan: string | null }>(
            'SELECT username, email, nama_tampilan FROM akun WHERE email = $1',
            [email],
          )
        : await client.query<{ username: string; email: string | null; nama_tampilan: string | null }>(
            'SELECT username, email, nama_tampilan FROM akun WHERE username = $1',
            [username],
          );
      if ((acc.rowCount ?? 0) === 0) return false;
      const row = acc.rows[0];
      if (!row.email) return false;

      const token = await buatTokenEmail(client, {
        username: row.username,
        email: row.email,
        tujuan: 'reset_password',
      });
      let hasil: { ok: boolean; error?: string };
      try {
        hasil = await getEmailProvider().sendPasswordResetEmail({
          to: row.email,
          nama: row.nama_tampilan || row.username,
          tautan: buatTautanReset(token),
        });
      } catch {
        hasil = { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
      }
      const status = hasil.ok ? 'terkirim' : 'belum_dikonfigurasi';
      await auditTx(client, row.username, 'email_reset_diminta', `${row.username} (${status})`);
      return hasil.ok;
    });
  } catch (e) {
    if (e instanceof BatasLajuError) return err('VALIDATION', e.message);
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }

  // Respons SELALU sama, ada maupun tidak ada akun — jangan ungkap
  // keberadaan akun di jalur ini.
  return ok({ resetTerkirim: terkirim });
}

// ============================================================
// auth.resetDenganToken — publik, tanpa login (Slice 2A)
// ============================================================
export async function authResetDenganToken(body: Body): Promise<ApiEnvelope> {
  const token = typeof body.token === 'string' ? body.token : '';
  const passwordBaru = body.password;
  if (!token || typeof passwordBaru !== 'string' || !passwordBaru) {
    return err('VALIDATION', 'Tautan reset tidak valid atau sudah kedaluwarsa. Minta tautan baru.');
  }

  type Outcome =
    | { kind: 'token-tidak-valid' }
    | { kind: 'password-tidak-valid'; peran: Peran }
    | { kind: 'ok'; username: string };
  let outcome: Outcome;
  try {
    outcome = await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      const pakai = await pakaiTokenEmail(client, token, 'reset_password');
      if (!pakai) return { kind: 'token-tidak-valid' } as const;
      const acc = await getAccountForUpdate(client, pakai.username);
      if (!acc) return { kind: 'token-tidak-valid' } as const;
      if (!validPasswordForRole(passwordBaru, acc.peran, pakai.username)) {
        return { kind: 'password-tidak-valid', peran: acc.peran } as const;
      }
      const hash = hashPasswordBaru(passwordBaru);
      await saveAccountFields(client, pakai.username, {
        password_hash: hash,
        salt: '',
        hash_ver: 'bcrypt-10',
        gagal_beruntun: 0,
        terkunci_sampai: null,
      });
      await client.query('DELETE FROM sesi WHERE username = $1', [pakai.username]);
      await auditTx(client, pakai.username, 'reset_password_token', pakai.username);
      return { kind: 'ok', username: pakai.username } as const;
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }

  if (outcome.kind === 'token-tidak-valid') {
    return err('VALIDATION', 'Tautan reset tidak valid atau sudah kedaluwarsa. Minta tautan baru.');
  }
  if (outcome.kind === 'password-tidak-valid') {
    return err('VALIDATION', passwordRuleMessage(outcome.peran));
  }
  return ok({ username: outcome.username });
}

// ============================================================
// Router untuk mempermudah pemetaan aksi -> handler
// ============================================================
export const authHandlers = {
  'auth.login': authLogin,
  'auth.logout': authLogout,
  'auth.resetPassword': authResetPassword,
  'auth.mintaReset': authMintaReset,
  'auth.resetDenganToken': authResetDenganToken,
  'me.get': meGet,
  'me.setKarakter': meSetKarakter,
  'me.setNamaTampilan': meSetNamaTampilan,
  'akun.setNamaTampilan': akunSetNamaTampilan,
} as const;

export type AuthAction = keyof typeof authHandlers;
