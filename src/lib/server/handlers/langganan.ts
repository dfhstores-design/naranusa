import type { PoolClient } from 'pg';
import { withTransaction } from '../db.ts';
import { ok, err, type ApiEnvelope } from '../errors.ts';
import { requireAuth } from '../auth.ts';
import { auditTx, isBusyError, waliPunyaMurid } from './auth.ts';
import {
  hitungStatus,
  statusLangganan,
  bacaSwitchFitur,
  JENJANG_VALID,
  type Jenjang,
} from '../premium.ts';

const HARI_MS = 24 * 60 * 60 * 1000;

function isJenjang(value: unknown): value is Jenjang {
  return typeof value === 'string' && (JENJANG_VALID as readonly string[]).includes(value);
}

function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const d = typeof value === 'string' ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function busyError(e: unknown): ApiEnvelope | null {
  if (isBusyError(e)) {
    return err('BUSY', 'Server sibuk, coba lagi sebentar.');
  }
  return null;
}

async function validasiMurid(client: PoolClient, username: string): Promise<ApiEnvelope | null> {
  const akunRes = await client.query(
    `SELECT peran FROM akun WHERE username = $1`,
    [username],
  );

  if ((akunRes.rowCount ?? 0) === 0) {
    return err('NOT_FOUND', 'Akun murid tidak ditemukan.');
  }

  if (akunRes.rows[0].peran !== 'murid') {
    return err('VALIDATION', 'Username harus akun murid.');
  }

  return null;
}

export async function langgananStatus(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['murid', 'orang_tua', 'pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const session = auth.ctx.session;
  const peran = session.peran;
  const username = session.username;

  let target: string;

  if (peran === 'murid') {
    target = username;
  } else if (peran === 'orang_tua') {
    const t = body.target;
    if (typeof t !== 'string' || t.trim() === '') {
      return err('VALIDATION', 'Target murid wajib diisi.');
    }
    target = t.trim();
  } else {
    const t = body.username;
    target = typeof t === 'string' && t.trim() !== '' ? t.trim() : username;
  }

  return withTransaction<ApiEnvelope>(async (client) => {
    if (peran === 'orang_tua') {
      const linked = await waliPunyaMurid(client, username, target);
      if (!linked) {
        return err('FORBIDDEN', 'Peran Anda tidak boleh melakukan ini.');
      }
    }

    const list = [];
    for (const jenjang of JENJANG_VALID) {
      const info = await statusLangganan(client, target, jenjang as Jenjang);
      list.push({
        jenjang,
        status: info.status,
        premium: info.premium,
        via: info.via,
        tka: info.tka,
        dalam_tenggang: info.dalam_tenggang,
        peringatan: info.peringatan,
        trial_tersisa_hari: info.trial_tersisa_hari,
        habis_pada: info.habis_pada,
      });
    }

    return ok({ username: target, langganan: list, switch: await bacaSwitchFitur(client) });
  });
}

export async function adminLanggananAktifkan(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const admin = auth.ctx.session.username;
  const username = body.username;
  const jenjangValue = body.jenjang;
  const paket = body.paket;
  const durasiHari = body.durasi_hari;
  const upgrade = body.upgrade === true;

  if (typeof username !== 'string' || username.trim() === '') {
    return err('VALIDATION', 'Username murid wajib diisi.');
  }

  if (!isJenjang(jenjangValue)) {
    return err('VALIDATION', 'Jenjang tidak valid.');
  }

  if (paket !== 'standar' && paket !== 'k6_tka') {
    return err('VALIDATION', 'Paket tidak valid.');
  }

  const tka = paket === 'k6_tka';
  if (tka && jenjangValue !== 'K6') {
    return err('VALIDATION', 'Paket K6+TKA hanya untuk jenjang K6.');
  }

  if (durasiHari !== 30 && durasiHari !== 90) {
    return err('VALIDATION', 'Durasi harus 30 atau 90 hari.');
  }

  try {
    return await withTransaction<ApiEnvelope>(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");

      const akunError = await validasiMurid(client, username.trim());
      if (akunError) return akunError;

      const usernameMurid = username.trim();
      const rowRes = await client.query(
        `SELECT trial_used,
                trial_habis,
                habis_pada,
                tka
           FROM langganan
          WHERE username = $1
            AND jenjang = $2
          FOR UPDATE`,
        [usernameMurid, jenjangValue],
      );

      const row = rowRes.rows[0] as
        | {
            trial_used: boolean;
            trial_habis: Date | string | null;
            habis_pada: Date | string | null;
            tka: boolean;
          }
        | undefined;

      const statusNow = hitungStatus(
        row
          ? {
              trial_habis: row.trial_habis,
              habis_pada: row.habis_pada,
              trial_used: row.trial_used,
            }
          : null,
      );

      if (upgrade) {
        if (jenjangValue !== 'K6') {
          return err('VALIDATION', 'Upgrade hanya untuk jenjang K6.');
        }

        if (!row || statusNow !== 'aktif' || row.tka) {
          return err(
            'VALIDATION',
            'Upgrade hanya untuk langganan K6 standar yang masih aktif.',
          );
        }

        await client.query(
          `UPDATE langganan
              SET tka = true,
                  status = 'aktif',
                  diperbarui_pada = now()
            WHERE username = $1
              AND jenjang = $2`,
          [usernameMurid, jenjangValue],
        );

        await auditTx(
          client,
          admin,
          'langganan_upgrade_tka',
        `upgrade TKA K6 untuk ${usernameMurid} oleh ${admin}`,
        );

        const hasil = await client.query(
          `SELECT mulai_pada, habis_pada, tka
             FROM langganan
            WHERE username = $1
              AND jenjang = $2`,
          [usernameMurid, jenjangValue],
        );

        const d = hasil.rows[0];
        return ok({
          username: usernameMurid,
          jenjang: jenjangValue,
          tka: d.tka,
          mulai_pada: iso(d.mulai_pada),
          habis_pada: iso(d.habis_pada),
          status: 'aktif',
        });
      }

      const mulai = new Date();
      const habis = new Date(mulai.getTime() + durasiHari * HARI_MS);

      await client.query(
        `INSERT INTO langganan (
           username,
           jenjang,
           status,
           tka,
           mulai_pada,
           habis_pada,
           sumber,
           diaktivasi_oleh,
           diaktivasi_pada,
           dibuat_pada,
           diperbarui_pada
         ) VALUES (
           $1,
           $2,
           'aktif',
           $3,
           $4,
           $5,
           'bayar',
           $6,
           now(),
           now(),
           now()
         )
         ON CONFLICT (username, jenjang) DO UPDATE SET
           status = 'aktif',
           tka = EXCLUDED.tka,
           mulai_pada = EXCLUDED.mulai_pada,
           habis_pada = EXCLUDED.habis_pada,
           sumber = 'bayar',
           diaktivasi_oleh = EXCLUDED.diaktivasi_oleh,
           diaktivasi_pada = now(),
           diperbarui_pada = now()`,
        [usernameMurid, jenjangValue, tka, mulai, habis, admin],
      );

      await auditTx(
        client,
        admin,
        'langganan_diaktifkan',
        `langganan ${jenjangValue} (${paket}, ${durasiHari} hari) diaktifkan untuk ${usernameMurid} oleh ${admin}`,
      );

      const hasil = await client.query(
        `SELECT mulai_pada, habis_pada, tka
           FROM langganan
          WHERE username = $1
            AND jenjang = $2`,
        [usernameMurid, jenjangValue],
      );

      const d = hasil.rows[0];
      return ok({
        username: usernameMurid,
        jenjang: jenjangValue,
        tka: d.tka,
        mulai_pada: iso(d.mulai_pada),
        habis_pada: iso(d.habis_pada),
        status: 'aktif',
      });
    });
  } catch (e) {
    const busy = busyError(e);
    if (busy) return busy;
    throw e;
  }
}

export async function adminLanggananBeriManual(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const admin = auth.ctx.session.username;
  const username = body.username;
  const jenjangValue = body.jenjang;
  const tka = body.tka === true;
  const berlakuSampai = typeof body.berlaku_sampai === 'string' ? body.berlaku_sampai : null;
  const alasan = typeof body.alasan === 'string' ? body.alasan : null;

  if (typeof username !== 'string' || username.trim() === '') {
    return err('VALIDATION', 'Username murid wajib diisi.');
  }

  if (!isJenjang(jenjangValue)) {
    return err('VALIDATION', 'Jenjang tidak valid.');
  }

  if (tka && jenjangValue !== 'K6') {
    return err('VALIDATION', 'TKA hanya untuk jenjang K6.');
  }

  if (berlakuSampai !== null) {
    const d = new Date(berlakuSampai);
    if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) {
      return err('VALIDATION', 'berlaku_sampai harus tanggal di masa depan.');
    }
  }

  try {
    return await withTransaction<ApiEnvelope>(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");

      const akunError = await validasiMurid(client, username.trim());
      if (akunError) return akunError;

      const usernameMurid = username.trim();
      await client.query(
        `INSERT INTO akses_premium_manual (
           username,
           jenjang,
           tka,
           dibuka_oleh,
           alasan,
           berlaku_sampai,
           aktif,
           dicabut_pada,
           dibuat_pada,
           diperbarui_pada
         ) VALUES (
           $1,
           $2,
           $3,
           $4,
           $5,
           $6,
           true,
           NULL,
           now(),
           now()
         )
         ON CONFLICT (username, jenjang) DO UPDATE SET
           tka = EXCLUDED.tka,
           dibuka_oleh = EXCLUDED.dibuka_oleh,
           alasan = EXCLUDED.alasan,
           berlaku_sampai = EXCLUDED.berlaku_sampai,
           aktif = true,
           dicabut_pada = NULL,
           diperbarui_pada = now()`,
        [usernameMurid, jenjangValue, tka, admin, alasan, berlakuSampai],
      );

      await auditTx(
        client,
        admin,
        'premium_manual_diberi',
        `premium manual ${jenjangValue} diberi untuk ${usernameMurid} oleh ${admin}`,
      );

      return ok({
        username: usernameMurid,
        jenjang: jenjangValue,
        tka,
        berlaku_sampai: berlakuSampai,
        aktif: true,
      });
    });
  } catch (e) {
    const busy = busyError(e);
    if (busy) return busy;
    throw e;
  }
}

export async function adminLanggananCabutManual(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const admin = auth.ctx.session.username;
  const username = body.username;
  const jenjangValue = body.jenjang;

  if (typeof username !== 'string' || username.trim() === '') {
    return err('VALIDATION', 'Username murid wajib diisi.');
  }

  if (!isJenjang(jenjangValue)) {
    return err('VALIDATION', 'Jenjang tidak valid.');
  }

  try {
    return await withTransaction<ApiEnvelope>(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");

      const usernameMurid = username.trim();
      const updateRes = await client.query(
        `UPDATE akses_premium_manual
            SET aktif = false,
                dicabut_pada = now(),
                diperbarui_pada = now()
          WHERE username = $1
            AND jenjang = $2
            AND aktif = true`,
        [usernameMurid, jenjangValue],
      );

      if ((updateRes.rowCount ?? 0) === 0) {
        return err('NOT_FOUND', 'Flag premium manual tidak ditemukan atau sudah dicabut.');
      }

      await auditTx(
        client,
        admin,
        'premium_manual_dicabut',
        `premium manual ${jenjangValue} dicabut untuk ${usernameMurid} oleh ${admin}`,
      );

      return ok({
        username: usernameMurid,
        jenjang: jenjangValue,
        aktif: false,
      });
    });
  } catch (e) {
    const busy = busyError(e);
    if (busy) return busy;
    throw e;
  }
}

export async function adminPengaturanAmbil(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  return withTransaction<ApiEnvelope>(async (client) => {
    return ok({ switch: await bacaSwitchFitur(client) });
  });
}

export async function adminPengaturanUbah(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const admin = auth.ctx.session.username;
  const kunci = body.kunci;
  const nilai = body.nilai;

  const whitelist = ['switch_custom', 'switch_uts', 'switch_uas', 'switch_tka'];
  if (typeof kunci !== 'string' || !whitelist.includes(kunci) || typeof nilai !== 'boolean') {
    return err('VALIDATION', 'Kunci pengaturan atau nilai tidak valid.');
  }

  return withTransaction<ApiEnvelope>(async (client) => {
    await client.query(
      `INSERT INTO pengaturan (kunci, nilai, diperbarui_oleh, diperbarui_pada)
       VALUES ($1, $2::jsonb, $3, now())
       ON CONFLICT (kunci) DO UPDATE SET nilai = EXCLUDED.nilai,
         diperbarui_oleh = EXCLUDED.diperbarui_oleh, diperbarui_pada = now()`,
      [kunci, JSON.stringify(nilai), admin],
    );

    await auditTx(
      client,
      admin,
      'pengaturan_diubah',
      `switch ${kunci} diubah menjadi ${nilai ? 'nyala' : 'mati'} oleh ${admin}`,
    );

    return ok({ switch: await bacaSwitchFitur(client) });
  });
}

export const langgananHandlers = {
  'langganan.status': langgananStatus,
  'admin.langganan.aktifkan': adminLanggananAktifkan,
  'admin.langganan.beriManual': adminLanggananBeriManual,
  'admin.langganan.cabutManual': adminLanggananCabutManual,
  'admin.pengaturan.ambil': adminPengaturanAmbil,
  'admin.pengaturan.ubah': adminPengaturanUbah,
};

export type LanggananAction = keyof typeof langgananHandlers;
