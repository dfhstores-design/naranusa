import { err, ok, type ApiEnvelope } from '../errors.ts';
import { query, withTransaction } from '../db.ts';
import { requireAuth, hashPasswordBaru } from '../auth.ts';
import type { Peran } from '../auth.ts';
import {
  normalizeUsername,
  validUsername,
  validUsernameForRole,
  passwordRuleMessage,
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
  const jenjangMentah = typeof rec.jenjang === 'string' ? rec.jenjang.trim().toUpperCase() : '';
  const jenjang =
    peran === 'murid' && ['K1', 'K2', 'K3', 'K4', 'K5', 'K6'].includes(jenjangMentah)
      ? jenjangMentah
      : null;

  if (!validUsernameForRole(username, peran)) {
    if (peran === 'murid') {
      return err('VALIDATION', 'Username murid harus 4–24 karakter (huruf/angka/spasi/titik/underscore/dash).');
    }
    return err('VALIDATION', 'Username tidak valid (3–32 karakter, huruf/angka/spasi/titik/underscore/dash).');
  }

  if (ROLES.indexOf(peran) < 0) return err('VALIDATION', 'peran tidak valid.');

  if (!validPasswordForRole(password, peran, username)) {
    return err('VALIDATION', passwordRuleMessage(peran));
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
        `INSERT INTO akun (username, peran, password_hash, salt, gagal_beruntun, terkunci_sampai, dibuat_oleh, dibuat_pada, jenjang)
         VALUES ($1, $2, $3, '', 0, NULL, $4, NOW(), $5)`,
        [username, peran, hash, auth.ctx.session.username, jenjang]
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


// ============================================================
// admin.akun.akses — kontrol penuh pemilik (Andri 12 Des 2026):
// buka 1 jenjang, 2 jenjang, semua jenjang, dan/atau semua fitur
// untuk anak, orang tua, atau guru. Untuk wali/guru, semua fitur
// berlaku ke murid yang terhubung dengannya.
// Body: { username, jenjang_terbuka: string[] | null,
//         semua_fitur?: boolean }
// jenjang_terbuka null = kembali mengikuti jenjang utama anak.
// ============================================================
const JENJANG_SEMUA = ['K1', 'K2', 'K3', 'K4', 'K5', 'K6'];

async function adminAkunAkses(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ADMIN_ROLES);
  if (!auth.ok) return err(auth.code, auth.message);
  const admin = auth.ctx.session.username;
  const rec = asRecord(body);
  const username = normalize(rec.username);
  if (!username) return err('VALIDATION', 'Username wajib diisi.');

  let jenjangTerbuka: string[] | null = null;
  if (rec.jenjang_terbuka !== null && rec.jenjang_terbuka !== undefined) {
    if (!Array.isArray(rec.jenjang_terbuka)) {
      return err('VALIDATION', 'jenjang_terbuka harus daftar jenjang atau null.');
    }
    jenjangTerbuka = [...new Set(rec.jenjang_terbuka.map((j) => String(j).trim().toUpperCase()))]
      .filter((j) => JENJANG_SEMUA.includes(j));
    if (jenjangTerbuka.length === 0) {
      return err('VALIDATION', 'Pilih minimal satu jenjang, atau null untuk mengikuti jenjang utama.');
    }
  }
  const semuaFitur = typeof rec.semua_fitur === 'boolean' ? rec.semua_fitur : undefined;

  try {
    return await withTransaction(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");
      const res = await client.query('SELECT peran FROM akun WHERE username = $1 FOR UPDATE', [username]);
      const akun = res.rows[0] as { peran: string } | undefined;
      if (!akun) return err('VALIDATION', 'Akun tidak ditemukan.');

      await client.query('UPDATE akun SET jenjang_terbuka = $2 WHERE username = $1', [
        username,
        jenjangTerbuka,
      ]);

      let muridTerdampak: string[] = [];
      if (semuaFitur !== undefined) {
        if (akun.peran === 'murid') {
          muridTerdampak = [username];
        } else {
          const rel = await client.query(
            'SELECT murid FROM wali_murid WHERE pemegang = $1',
            [username],
          );
          muridTerdampak = (rel.rows as Array<{ murid: string }>).map((r) => r.murid);
        }
        for (const murid of muridTerdampak) {
          if (semuaFitur) {
            for (const jenjang of JENJANG_SEMUA) {
              await client.query(
                `INSERT INTO akses_premium_manual
                   (username, jenjang, tka, dibuka_oleh, alasan, berlaku_sampai,
                    aktif, dicabut_pada, dibuat_pada, diperbarui_pada)
                 VALUES ($1, $2, $3, $4, 'kontrol penuh pemilik', NULL,
                         true, NULL, now(), now())
                 ON CONFLICT (username, jenjang) DO UPDATE SET
                   tka = EXCLUDED.tka, dibuka_oleh = EXCLUDED.dibuka_oleh,
                   alasan = EXCLUDED.alasan, berlaku_sampai = NULL,
                   aktif = true, dicabut_pada = NULL, diperbarui_pada = now()`,
                [murid, jenjang, jenjang === 'K6', admin],
              );
            }
          } else {
            await client.query(
              `UPDATE akses_premium_manual
                  SET aktif = false, dicabut_pada = now(), diperbarui_pada = now()
                WHERE username = $1 AND aktif = true`,
              [murid],
            );
          }
        }
      }

      await auditTx(
        client,
        admin,
        'akses_pemilik_diubah',
        `${username} (${akun.peran}): jenjang_terbuka=${jenjangTerbuka ? jenjangTerbuka.join(',') : '(ikut jenjang utama)'}` +
          (semuaFitur === undefined
            ? ''
            : `; semua_fitur=${semuaFitur ? 'dibuka' : 'dicabut'} untuk ${muridTerdampak.join(',') || '(tidak ada murid terhubung)'}`),
      );
      return ok({ username, peran: akun.peran, jenjang_terbuka: jenjangTerbuka, semua_fitur: semuaFitur ?? null, murid_terdampak: muridTerdampak });
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }
}


// ============================================================
// admin.dashboard — data dashboard pemilik /pemilik (12 Des 2026):
// statistik ringkas + semua akun dengan jenjang/akses/langganan.
// Khusus pemilik_admin.
// ============================================================
async function adminDashboard(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ADMIN_ROLES);
  if (!auth.ok) return err(auth.code, auth.message);

  const satu = async (sql: string): Promise<number> => {
    try {
      const res = await query<{ n: string }>(sql, []);
      return Number(res.rows[0]?.n) || 0;
    } catch {
      return 0;
    }
  };

  const [totalAkun, murid, wali, guru, waliTerverifikasi, pendaftar7, pendaftar30,
    muridAktif7, soalDikerjakan, langgananAktif, trialAktif, pembayaranBaru] =
    await Promise.all([
      satu('SELECT count(*)::text AS n FROM akun'),
      satu("SELECT count(*)::text AS n FROM akun WHERE peran = 'murid'"),
      satu("SELECT count(*)::text AS n FROM akun WHERE peran = 'orang_tua'"),
      satu("SELECT count(*)::text AS n FROM akun WHERE peran = 'guru'"),
      satu("SELECT count(*)::text AS n FROM akun WHERE peran = 'orang_tua' AND email_terverifikasi = true"),
      satu("SELECT count(*)::text AS n FROM akun WHERE dibuat_pada >= now() - interval '7 days'"),
      satu("SELECT count(*)::text AS n FROM akun WHERE dibuat_pada >= now() - interval '30 days'"),
      satu("SELECT count(DISTINCT username)::text AS n FROM progres WHERE terakhir_pada >= now() - interval '7 days'"),
      satu('SELECT coalesce(sum(percobaan),0)::text AS n FROM progres'),
      satu("SELECT count(*)::text AS n FROM langganan WHERE habis_pada >= now()"),
      satu("SELECT count(*)::text AS n FROM langganan WHERE trial_habis >= now()"),
      satu("SELECT count(*)::text AS n FROM pembayaran WHERE status = 'baru'"),
    ]);

  let accounts: unknown[] = [];
  try {
    const res = await query(
      `SELECT a.username, a.peran, a.nama_tampilan, a.email, a.email_terverifikasi,
              a.jenjang, a.jenjang_terbuka, a.dibuat_oleh, a.dibuat_pada,
              a.terkunci_sampai,
              (SELECT count(*) FROM wali_murid w WHERE w.pemegang = a.username) AS jumlah_murid,
              (SELECT string_agg(DISTINCT l.jenjang || ':' || l.status, ', ')
                 FROM langganan l WHERE l.username = a.username) AS langganan,
              EXISTS (SELECT 1 FROM akses_premium_manual m
                       WHERE m.username = a.username AND m.aktif = true) AS premium_manual
         FROM akun a
        ORDER BY a.dibuat_pada DESC NULLS LAST, a.username ASC
        LIMIT 1000`,
      [],
    );
    accounts = (res.rows as Array<Record<string, unknown>>).map((row) => ({
      username: row.username,
      peran: row.peran,
      nama_tampilan: row.nama_tampilan ?? null,
      email: row.email ?? null,
      email_terverifikasi: row.email_terverifikasi === true,
      jenjang: row.jenjang ?? null,
      jenjang_terbuka: Array.isArray(row.jenjang_terbuka) ? row.jenjang_terbuka : null,
      dibuat_oleh: row.dibuat_oleh ?? null,
      dibuat_pada: toIso(row.dibuat_pada as Date | string | null),
      terkunci_sampai: toIso(row.terkunci_sampai as Date | string | null),
      jumlah_murid: Number(row.jumlah_murid) || 0,
      langganan: row.langganan ?? null,
      premium_manual: row.premium_manual === true,
    }));
  } catch {
    accounts = [];
  }

  return ok({
    statistik: {
      total_akun: totalAkun, murid, wali, guru,
      wali_terverifikasi: waliTerverifikasi,
      pendaftar_7_hari: pendaftar7, pendaftar_30_hari: pendaftar30,
      murid_aktif_7_hari: muridAktif7, soal_dikerjakan: soalDikerjakan,
      langganan_aktif: langgananAktif, trial_aktif: trialAktif,
      pembayaran_baru: pembayaranBaru,
    },
    accounts,
  });
}

export type AdminAkunAction =
  | 'admin.accounts.list'
  | 'admin.accounts.create'
  | 'admin.audit.list'
  | 'admin.wali.link'
  | 'admin.wali.unlink'
  | 'admin.wali.list'
  | 'admin.akun.akses'
  | 'admin.dashboard';

export const adminAkunHandlers: Record<AdminAkunAction, (body: Record<string, unknown>) => Promise<ApiEnvelope>> = {
  'admin.accounts.list': adminAccountsList,
  'admin.accounts.create': adminAccountCreate,
  'admin.audit.list': adminAuditList,
  'admin.wali.link': adminWaliLink,
  'admin.wali.unlink': adminWaliUnlink,
  'admin.wali.list': adminWaliList,
  'admin.akun.akses': adminAkunAkses,
  'admin.dashboard': adminDashboard,
};
