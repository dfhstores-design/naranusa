import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { withTransaction, query } from './db.ts';

export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 jam
export const MAX_FAILS = 5;
export const LOCK_MINUTES = 15;
export const BCRYPT_ROUNDS = 10;

export type Peran = 'murid' | 'orang_tua' | 'guru' | 'pemilik_admin';

export interface Akun {
  username: string;
  nama_tampilan: string | null;
  peran: Peran;
  password_hash: string;
  salt: string | null;
  hash_ver: string | null;
  gagal_beruntun: number;
  terkunci_sampai: Date | null;
  dibuat_oleh: string | null;
  dibuat_pada: Date | null;
  karakter: string | null;
}

export interface SesiAktif {
  username: string;
  peran: Peran;
}

function getPepper(): string {
  const p = process.env.NARANUSA_PEPPER;
  if (!p) {
    throw new Error('NARANUSA_PEPPER tidak diset.');
  }
  return p;
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

// Legacy (pra-v8): sha256(pepper + ':' + salt + ':' + password) -> hex
export function hashPasswordLama(password: string, salt: string): string {
  return sha256Hex(getPepper() + ':' + salt + ':' + password);
}

// Baru (v8+): bcrypt(pepper.slice(0,32) + ':' + password, rounds=10)
export function hashPasswordBaru(password: string): string {
  const p = getPepper().slice(0, 32) + ':' + password;
  return bcrypt.hashSync(p, BCRYPT_ROUNDS);
}

export interface AkunHashRingkas {
  password_hash: string;
  salt: string | null;
}

/**
 * Verifikasi password persis seperti GAS:
 * - hash diawali '$2' -> bcrypt compare; error/corrupt -> false (bukan throw)
 * - selain itu -> legacy SHA-256
 */
export function verifyPassword(password: string, akun: AkunHashRingkas): boolean {
  const stored = String(akun.password_hash ?? '');
  if (stored.indexOf('$2') === 0) {
    try {
      return bcrypt.compareSync(getPepper().slice(0, 32) + ':' + password, stored);
    } catch {
      return false;
    }
  }
  const legacy = hashPasswordLama(password, String(akun.salt ?? ''));
  // Bandingkan constant-time terhadap hex string; panjang harus sama dulu.
  const a = Buffer.from(legacy, 'utf8');
  const b = Buffer.from(stored, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function generateToken(): string {
  // 32 byte random -> hex (setara randomHex_(32) di GAS)
  return randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return sha256Hex(getPepper() + ':' + token);
}

/**
 * Buat sesi baru untuk username. Mengembalikan token plaintext.
 * Token di DB disimpan sebagai hash(pepper + ':' + token).
 */
export async function createSession(username: string): Promise<string> {
  const token = generateToken();
  const tokenHash = hashToken(token);
  const berlakuSampai = new Date(Date.now() + SESSION_TTL_MS);
  await query(
    `INSERT INTO sesi (token, username, berlaku_sampai, dibuat_pada)
     VALUES ($1, $2, $3, NOW())`,
    [tokenHash, username, berlakuSampai],
  );
  return token;
}

/**
 * Validasi token. Mengembalikan { username, peran } atau null.
 * Perilaku sama dengan GAS:
 * - token tidak ada/tidak string -> null
 * - baris sesi tidak ditemukan -> null
 * - kedaluwarsa -> hapus baris, return null
 * - akun hilang -> null
 */
export async function validateToken(token: unknown): Promise<SesiAktif | null> {
  if (typeof token !== 'string' || !token) return null;
  const tokenHash = hashToken(token);

  const res = await query<{ username: string; berlaku_sampai: Date }>(
    `SELECT username, berlaku_sampai FROM sesi WHERE token = $1`,
    [tokenHash],
  );
  if (res.rowCount === 0) return null;

  const row = res.rows[0];
  const exp = row.berlaku_sampai instanceof Date
    ? row.berlaku_sampai.getTime()
    : new Date(row.berlaku_sampai).getTime();
  if (isNaN(exp) || exp <= Date.now()) {
    await query(`DELETE FROM sesi WHERE token = $1`, [tokenHash]);
    return null;
  }

  const acc = await query<{ username: string; peran: Peran }>(
    `SELECT username, peran FROM akun WHERE username = $1`,
    [row.username],
  );
  if (acc.rowCount === 0) return null;
  return { username: acc.rows[0].username, peran: acc.rows[0].peran };
}

export async function deleteSession(token: unknown): Promise<boolean> {
  if (typeof token !== 'string' || !token) return false;
  const tokenHash = hashToken(token);
  const res = await query(`DELETE FROM sesi WHERE token = $1`, [tokenHash]);
  return (res.rowCount ?? 0) > 0;
}

export async function deleteAllSessionsForUser(username: string): Promise<number> {
  const res = await query(`DELETE FROM sesi WHERE username = $1`, [username]);
  return res.rowCount ?? 0;
}

export async function catatAudit(
  pelaku: string | null,
  aksi: string,
  rincian: Record<string, unknown> | string = {},
): Promise<void> {
  const payload = typeof rincian === 'string' ? rincian : rincian;
  await query(
    `INSERT INTO audit (waktu, pelaku, aksi, rincian) VALUES (NOW(), $1, $2, $3::jsonb)`,
    [pelaku, aksi, JSON.stringify(payload)],
  );
}

export async function getAkun(username: string): Promise<Akun | null> {
  const res = await query<Akun>(
    `SELECT username, nama_tampilan, peran, password_hash, salt, hash_ver,
            gagal_beruntun, terkunci_sampai, dibuat_oleh, dibuat_pada, karakter
       FROM akun WHERE username = $1`,
    [username],
  );
  if (res.rowCount === 0) return null;
  const a = res.rows[0];
  return { ...a, gagal_beruntun: Number(a.gagal_beruntun) || 0 };
}

export interface AuthContext {
  session: SesiAktif;
  token: string;
}

export type RequireAuthResult =
  | { ok: true; ctx: AuthContext }
  | { ok: false; code: 'UNAUTHORIZED' | 'FORBIDDEN'; message: string };

/**
 * Samakan dengan requireAuth_ di GAS:
 * - token tidak valid -> UNAUTHORIZED "Sesi tidak valid atau sudah berakhir. Masuk lagi."
 * - peran tidak diizinkan -> FORBIDDEN "Peran Anda tidak boleh melakukan ini."
 */
export async function requireAuth(
  body: Record<string, unknown>,
  allowedRoles: Peran[] | null,
): Promise<RequireAuthResult> {
  const sess = await validateToken(body.token);
  if (!sess) {
    return { ok: false, code: 'UNAUTHORIZED', message: 'Sesi tidak valid atau sudah berakhir. Masuk lagi.' };
  }
  if (allowedRoles && !allowedRoles.includes(sess.peran)) {
    return { ok: false, code: 'FORBIDDEN', message: 'Peran Anda tidak boleh melakukan ini.' };
  }
  return { ok: true, ctx: { session: sess, token: String(body.token) } };
}

// Ekspos helper transaksi agar handler bisa memakai pola DB yang sama.
export { withTransaction };
// Ekspos query untuk handler yang butuh query langsung (tanpa transaksi).
export { query };

/** Jenjang kunci akun murid; null = tidak dikunci (akun lama). */
export async function bacaJenjangAkun(username: string): Promise<string | null> {
  return (await bacaAksesJenjang(username)).jenjang;
}

/** Jenjang utama + daftar jenjang terbuka (kontrol pemilik). */
export async function bacaAksesJenjang(
  username: string,
): Promise<{ jenjang: string | null; jenjang_terbuka: string[] | null }> {
  try {
    const res = await query<{ jenjang: string | null; jenjang_terbuka: string[] | null }>(
      'SELECT jenjang, jenjang_terbuka FROM akun WHERE username = $1',
      [username],
    );
    const row = res.rows[0];
    return {
      jenjang: typeof row?.jenjang === 'string' && row.jenjang !== '' ? row.jenjang : null,
      jenjang_terbuka: Array.isArray(row?.jenjang_terbuka) ? row.jenjang_terbuka : null,
    };
  } catch {
    return { jenjang: null, jenjang_terbuka: null };
  }
}
