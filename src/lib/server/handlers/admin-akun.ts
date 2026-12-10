import { err, ok, type ApiEnvelope } from '../errors.ts';
import { query, withTransaction } from '../db.ts';
import { requireAuth, hashPasswordBaru } from '../auth.ts';
import type { Peran } from '../auth.ts';
import {
  normalizeUsername,
  validUsername,
  validUsernameForRole,
  passwordLenForRole,
  validPasswordForRole,
  auditTx,
  isBusyError,
} from './auth.ts';

const ADMIN_ROLES: Peran[] = ['pemilik_admin'];
const ROLES: readonly string[] = ['murid', 'orang_tua', 'guru', 'pemilik_admin'];
const WALI_ROLES: readonly string[] = ['orang_tua', 'guru'];

interface AkunRow {
  username: string;
  peran: string;
  gagal_beruntun: number | null;
  terkunci_sampai: Date | string | null;
  dibuat_oleh: string | null;
  dibuat_pada: Date | string | null;
}

interface AuditRow {
  waktu: Date | string | null;
  pelaku: string | null;
  aksi: string | null;
  rincian: unknown;
}

interface WaliRow {
  pemegang: string;
  murid: string;
  peran_pemegang: string | null;
  dibuat_oleh: string | null;
  dibuat_pada: Date | string | null;
}

function asRecord(body: unknown): Record<string, unknown> {
  return typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
}

function normalize(value: unknown): string {
  return normalizeUsername(typeof value === 'string' ? value : '');
}

function toIso(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return String(value);
}

async function adminAccountsList(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ADMIN_ROLES);
  if (!auth.ok) return err(auth.code, auth.message);

  const result = await query<AkunRow>(
    `SELECT username, peran, gagal_beruntun, terkunci_sampai, dibuat_oleh, dibuat_pada
     FROM akun
     ORDER BY username ASC`,
    []
  );

  const accounts = result.rows.map((row) => ({
    username: row.username,
    peran: row.peran,
    gagal_beruntun: row.gagal_beruntun ?? 0,
    terkunci_sampai: toIso(row.terkunci_sampai),
    dibuat_oleh: row.dibuat_oleh ?? '',
    dibuat_pada: toIso(row.dibuat_pada),
  }));

  return ok({ accounts });
}

async function adminAccountCreate(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ADMIN_ROLES);
  if (!auth.ok) return err(auth.code, auth.message);

  const rec = asRecord(body);
  const username = normalize(rec.username);
  const peran = typeof rec.peran === 'string' ? rec.peran : '';
  const password = typeof rec.password === 'string' ? rec.password : '';

  if (!validUsernameForRole(username, peran)) {
    if (peran === 'murid') {
      return err('VALIDATION', 'Username murid harus 4–24 karakter (huruf/angka/spasi/titik/underscore/dash).');
    }
    return err('VALIDATION', 'Username tidak valid (3–32 karakter, huruf/angka/spasi/titik/underscore/dash).');
  }

  if (ROLES.indexOf(peran) < 0) return err('VALIDATION', 'peran tidak valid.');

  if (!validPasswordForRole(password, peran, username)) {
    return err('VALIDATION', 'Password harus tepat ' + passwordLenForRole(peran) + ' karakter untuk peran ' + peran + '.');
  }

  try {
    return await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");

      const existing = await client.query<{ username: string }>(
        `SELECT username FROM akun WHERE username = $1`,
        [username]
      );
      if ((existing.rowCount ?? 0) > 0) return err('CONFLICT', 'Username sudah dipakai.');

      const hash = await hashPasswordBaru(password);

      await client.query(
        `INSERT INTO akun (username, peran, password_hash, salt, gagal_beruntun, terkunci_sampai, dibuat_oleh, dibuat_pada)
         VALUES ($1, $2, $3, '', 0, NULL, $4, NOW())`,
        [username, peran, hash, auth.ctx.session.username]
      );

      await auditTx(client, auth.ctx.session.username, 'akun_dibuat', username + ' (' + peran + ')');

      return ok({ username, peran });
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }
}

async function adminAuditList(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ADMIN_ROLES);
  if (!auth.ok) return err(auth.code, auth.message);

  const rec = asRecord(body);
  const rawLimit = rec.limit;
  const limit = typeof rawLimit === 'number' && rawLimit > 0 ? Math.min(rawLimit, 200) : 100;

  const result = await query<AuditRow>(
    `SELECT waktu, pelaku, aksi, rincian
     FROM audit
     ORDER BY waktu DESC, id DESC
     LIMIT $1`,
    [limit]
  );

  const audit = result.rows.map((row) => ({
    waktu: toIso(row.waktu),
    pelaku: row.pelaku ?? '',
    aksi: row.aksi ?? '',
    rincian: row.rincian ?? '',
  }));

  return ok({ audit });
}

async function adminWaliLink(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ADMIN_ROLES);
  if (!auth.ok) return err(auth.code, auth.message);

  const rec = asRecord(body);
  const pemegang = normalize(rec.pemegang);
  const murid = normalize(rec.murid);

  if (!validUsername(pemegang) || !validUsernameForRole(murid, 'murid')) {
    return err('VALIDATION', 'Username pemegang wajib valid; username murid harus 4–24 karakter.');
  }
  if (pemegang === murid) return err('VALIDATION', 'Pemegang tidak boleh sama dengan murid.');

  try {
    return await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");

      const accP = await client.query<{ username: string; peran: string }>(
        `SELECT username, peran FROM akun WHERE username = $1`,
        [pemegang]
      );
      if ((accP.rowCount ?? 0) === 0) return err('NOT_FOUND', 'Akun pemegang tidak ditemukan.');

      const peranPemegang = accP.rows[0].peran;
      if (WALI_ROLES.indexOf(peranPemegang) < 0) {
        return err('VALIDATION', 'Pemegang harus berperan orang_tua atau guru.');
      }

      const accM = await client.query<{ username: string; peran: string }>(
        `SELECT username, peran FROM akun WHERE username = $1`,
        [murid]
      );
      if ((accM.rowCount ?? 0) === 0) return err('NOT_FOUND', 'Akun murid tidak ditemukan.');
      if (accM.rows[0].peran !== 'murid') return err('VALIDATION', 'Target murid harus berperan murid.');

      const existing = await client.query<{ pemegang: string }>(
        `SELECT pemegang FROM wali_murid WHERE murid = $1`,
        [murid]
      );
      if ((existing.rowCount ?? 0) > 0) return err('ALREADY_LINKED', 'Murid ini sudah punya pemegang.');

      await client.query(
        `INSERT INTO wali_murid (pemegang, murid, peran_pemegang, dibuat_oleh, dibuat_pada)
         VALUES ($1, $2, $3, $4, NOW())`,
        [pemegang, murid, peranPemegang, auth.ctx.session.username]
      );

      await auditTx(client, auth.ctx.session.username, 'wali_link', pemegang + ' -> ' + murid);

      return ok({ pemegang, murid, peran_pemegang: peranPemegang });
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }
}

async function adminWaliUnlink(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ADMIN_ROLES);
  if (!auth.ok) return err(auth.code, auth.message);

  const rec = asRecord(body);
  const pemegang = normalize(rec.pemegang);
  const murid = normalize(rec.murid);

  if (!validUsername(pemegang) || !validUsernameForRole(murid, 'murid')) {
    return err('VALIDATION', 'Username pemegang wajib valid; username murid harus 4–24 karakter.');
  }

  try {
    return await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");

      const result = await client.query(
        `DELETE FROM wali_murid WHERE pemegang = $1 AND murid = $2`,
        [pemegang, murid]
      );

      if ((result.rowCount ?? 0) === 0) return err('NOT_FOUND', 'Pemetaan tidak ditemukan.');

      await auditTx(client, auth.ctx.session.username, 'wali_unlink', pemegang + ' -> ' + murid);

      return ok({ pemegang, murid });
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }
}

async function adminWaliList(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ADMIN_ROLES);
  if (!auth.ok) return err(auth.code, auth.message);

  const rec = asRecord(body);
  const filterPemegang = rec.pemegang ? normalize(rec.pemegang) : '';
  const filterMurid = rec.murid ? normalize(rec.murid) : '';

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filterPemegang) {
    params.push(filterPemegang);
    conditions.push(`pemegang = $${params.length}`);
  }
  if (filterMurid) {
    params.push(filterMurid);
    conditions.push(`murid = $${params.length}`);
  }

  const sql = `SELECT pemegang, murid, peran_pemegang, dibuat_oleh, dibuat_pada
               FROM wali_murid` +
    (conditions.length > 0 ? ` WHERE ${conditions.join(' AND ')}` : '') +
    ` ORDER BY pemegang ASC, murid ASC`;

  const result = await query<WaliRow>(sql, params);

  const wali = result.rows.map((row) => ({
    pemegang: row.pemegang,
    murid: row.murid,
    peran_pemegang: row.peran_pemegang ?? '',
    dibuat_oleh: row.dibuat_oleh ?? '',
    dibuat_pada: toIso(row.dibuat_pada),
  }));

  return ok({ wali });
}

export type AdminAkunAction =
  | 'admin.accounts.list'
  | 'admin.accounts.create'
  | 'admin.audit.list'
  | 'admin.wali.link'
  | 'admin.wali.unlink'
  | 'admin.wali.list';

export const adminAkunHandlers: Record<AdminAkunAction, (body: Record<string, unknown>) => Promise<ApiEnvelope>> = {
  'admin.accounts.list': adminAccountsList,
  'admin.accounts.create': adminAccountCreate,
  'admin.audit.list': adminAuditList,
  'admin.wali.link': adminWaliLink,
  'admin.wali.unlink': adminWaliUnlink,
  'admin.wali.list': adminWaliList,
};
