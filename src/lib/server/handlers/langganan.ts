import type { PoolClient } from 'pg';
import { createHash, timingSafeEqual } from 'node:crypto';
import { withTransaction } from '../db.ts';
import { ok, err, type ApiEnvelope } from '../errors.ts';
import { requireAuth } from '../auth.ts';
import { auditTx, isBusyError, waliPunyaMurid } from './auth.ts';
import { getEmailProvider } from '../email.ts';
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringAtauNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function angkaAtauNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function validNilaiPengaturan(kunci: unknown, nilai: unknown): boolean {
  if (typeof kunci !== 'string') return false;

  if (
    kunci === 'switch_custom' ||
    kunci === 'switch_uts' ||
    kunci === 'switch_uas' ||
    kunci === 'switch_tka'
  ) {
    return typeof nilai === 'boolean';
  }

  if (
    kunci === 'harga_standar_30' ||
    kunci === 'harga_standar_90' ||
    kunci === 'harga_k6tka_30' ||
    kunci === 'harga_k6tka_90'
  ) {
    return (
      nilai === null ||
      (typeof nilai === 'number' && Number.isInteger(nilai) && nilai >= 0 && nilai <= 100000000)
    );
  }

  if (kunci === 'tautan_bayar') {
    if (nilai === null) return true;
    if (typeof nilai !== 'string' || nilai.length > 500) return false;
    try {
      return new URL(nilai).protocol === 'https:';
    } catch {
      return false;
    }
  }

  return false;
}

export function verifikasiSignatureLynk(
  grandTotal: unknown,
  refId: unknown,
  messageId: unknown,
  signature: unknown,
  merchantKey: string,
): boolean {
  if (typeof grandTotal !== 'number' || !Number.isFinite(grandTotal)) return false;
  if (typeof refId !== 'string' || refId === '') return false;
  if (typeof messageId !== 'string' || messageId === '') return false;
  if (typeof signature !== 'string' || !/^[a-fA-F0-9]{64}$/.test(signature)) return false;
  if (typeof merchantKey !== 'string' || merchantKey === '') return false;

  const expected = createHash('sha256')
    .update(`${Math.trunc(grandTotal)}${refId}${messageId}${merchantKey}`)
    .digest('hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  const signatureBuffer = Buffer.from(signature, 'hex');

  if (expectedBuffer.length !== signatureBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, signatureBuffer);
}

async function bacaHargaPengaturan(client: PoolClient): Promise<{
  harga: {
    standar_30: number | null;
    standar_90: number | null;
    k6tka_30: number | null;
    k6tka_90: number | null;
  };
  tautan_bayar: string | null;
}> {
  const kosong = {
    harga: {
      standar_30: null,
      standar_90: null,
      k6tka_30: null,
      k6tka_90: null,
    },
    tautan_bayar: null,
  };

  try {
    const res = await client.query(
      `SELECT kunci, nilai
         FROM pengaturan
        WHERE kunci = ANY($1::text[])`,
      [[
        'harga_standar_30',
        'harga_standar_90',
        'harga_k6tka_30',
        'harga_k6tka_90',
        'tautan_bayar',
      ]],
    );

    const map = new Map<string, unknown>();
    for (const row of res.rows as Array<{ kunci: string; nilai: unknown }>) {
      map.set(row.kunci, row.nilai);
    }

    const angka = (kunci: string): number | null => {
      const v = map.get(kunci);
      return typeof v === 'number' ? v : null;
    };

    const tautan = map.get('tautan_bayar');

    return {
      harga: {
        standar_30: angka('harga_standar_30'),
        standar_90: angka('harga_standar_90'),
        k6tka_30: angka('harga_k6tka_30'),
        k6tka_90: angka('harga_k6tka_90'),
      },
      tautan_bayar: typeof tautan === 'string' ? tautan : null,
    };
  } catch {
    return kosong;
  }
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

type AktivasiEmail = {
  usernameMurid: string;
  jenjang: Jenjang;
  paketLabel: string;
  habisPada: string | null;
};

type HasilAktivasi =
  | { jenis: 'galat'; envelope: ApiEnvelope }
  | { jenis: 'sukses'; data: Record<string, unknown>; aktivasi: AktivasiEmail };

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
    const hasil = await withTransaction<HasilAktivasi>(async (client) => {
      await client.query("SET LOCAL lock_timeout = '10s'");

      const akunError = await validasiMurid(client, username.trim());
      if (akunError) return { jenis: 'galat', envelope: akunError };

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
          return {
            jenis: 'galat',
            envelope: err('VALIDATION', 'Upgrade hanya untuk jenjang K6.'),
          };
        }

        if (!row || statusNow !== 'aktif' || row.tka) {
          return {
            jenis: 'galat',
            envelope: err(
              'VALIDATION',
              'Upgrade hanya untuk langganan K6 standar yang masih aktif.',
            ),
          };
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

        const hasilQuery = await client.query(
          `SELECT mulai_pada, habis_pada, tka
             FROM langganan
            WHERE username = $1
              AND jenjang = $2`,
          [usernameMurid, jenjangValue],
        );

        const d = hasilQuery.rows[0];
        return {
          jenis: 'sukses',
          data: {
            username: usernameMurid,
            jenjang: jenjangValue,
            tka: d.tka,
            mulai_pada: iso(d.mulai_pada),
            habis_pada: iso(d.habis_pada),
            status: 'aktif',
          },
          aktivasi: {
            usernameMurid,
            jenjang: jenjangValue,
            paketLabel: 'Upgrade TKA Kelas 6',
            habisPada: iso(d.habis_pada),
          },
        };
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

      const hasilQuery = await client.query(
        `SELECT mulai_pada, habis_pada, tka
           FROM langganan
          WHERE username = $1
            AND jenjang = $2`,
        [usernameMurid, jenjangValue],
      );

      const d = hasilQuery.rows[0];

      const paketLabel =
        paket === 'k6_tka'
          ? `Kelas 6 + TKA ${durasiHari} hari`
          : `Standar ${durasiHari} hari`;

      return {
        jenis: 'sukses',
        data: {
          username: usernameMurid,
          jenjang: jenjangValue,
          tka: d.tka,
          mulai_pada: iso(d.mulai_pada),
          habis_pada: iso(d.habis_pada),
          status: 'aktif',
        },
        aktivasi: {
          usernameMurid,
          jenjang: jenjangValue,
          paketLabel,
          habisPada: iso(d.habis_pada),
        },
      };
    });

    if (hasil.jenis === 'galat') {
      return hasil.envelope;
    }

    let emailTerkirim = false;
    let statusEmail = 'tidak ada email';

    try {
      const wali = await withTransaction<{ email: string; nama: string | null } | null>(
        async (client) => {
          const res = await client.query(
            `SELECT a.username, a.nama_tampilan, a.email
               FROM wali_murid w
               JOIN akun a ON a.username = w.pemegang
              WHERE w.murid = $1
                AND a.email IS NOT NULL
                AND a.email_terverifikasi = true
              LIMIT 1`,
            [hasil.aktivasi.usernameMurid],
          );

          if ((res.rowCount ?? 0) === 0) return null;

          const row = res.rows[0];
          return {
            email: row.email as string,
            nama: stringAtauNull(row.nama_tampilan),
          };
        },
      );

      if (wali) {
        try {
          const kirim = await getEmailProvider().sendLanggananAktif({
            to: wali.email,
            namaWali: wali.nama ?? 'Bapak/Ibu',
            usernameAnak: hasil.aktivasi.usernameMurid,
            jenjang: hasil.aktivasi.jenjang,
            paketLabel: hasil.aktivasi.paketLabel,
            habisPada: hasil.aktivasi.habisPada ?? '',
          });
          emailTerkirim = kirim.ok;
          statusEmail = kirim.ok ? 'terkirim' : 'gagal';
        } catch {
          statusEmail = 'gagal';
        }
      }
    } catch {
      statusEmail = 'gagal';
    }

    try {
      await withTransaction<void>(async (client) => {
        await auditTx(
          client,
          admin,
          'email_langganan_aktif',
          `email langganan aktif ${hasil.aktivasi.jenjang} untuk ${hasil.aktivasi.usernameMurid}: ${statusEmail}`,
        );
      });
    } catch {
      // Kegagalan audit email tidak membatalkan aktivasi.
    }

    return ok({ ...hasil.data, email_terkirim: emailTerkirim });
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
    const harga = await bacaHargaPengaturan(client);
    return ok({
      switch: await bacaSwitchFitur(client),
      harga: harga.harga,
      tautan_bayar: harga.tautan_bayar,
    });
  });
}

export async function adminPengaturanUbah(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const admin = auth.ctx.session.username;
  const kunci = body.kunci;
  const nilai = body.nilai;

  if (!validNilaiPengaturan(kunci, nilai)) {
    return err('VALIDATION', 'Kunci pengaturan atau nilai tidak valid.');
  }

  const kunciStr = kunci as string;

  let ringkas: string;
  if (typeof nilai === 'boolean') {
    ringkas = nilai ? 'nyala' : 'mati';
  } else if (kunciStr === 'tautan_bayar') {
    ringkas = nilai === null ? 'dikosongkan' : 'diperbarui';
  } else if (typeof nilai === 'number') {
    ringkas = String(nilai);
  } else {
    ringkas = 'dikosongkan';
  }

  return withTransaction<ApiEnvelope>(async (client) => {
    await client.query(
      `INSERT INTO pengaturan (kunci, nilai, diperbarui_oleh, diperbarui_pada)
       VALUES ($1, $2::jsonb, $3, now())
       ON CONFLICT (kunci) DO UPDATE SET nilai = EXCLUDED.nilai,
         diperbarui_oleh = EXCLUDED.diperbarui_oleh, diperbarui_pada = now()`,
      [kunciStr, JSON.stringify(nilai), admin],
    );

    await auditTx(
      client,
      admin,
      'pengaturan_diubah',
      `pengaturan ${kunciStr} diubah (${ringkas}) oleh ${admin}`,
    );

    const harga = await bacaHargaPengaturan(client);
    return ok({
      switch: await bacaSwitchFitur(client),
      harga: harga.harga,
      tautan_bayar: harga.tautan_bayar,
    });
  });
}

export async function langgananInfo(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['murid', 'orang_tua', 'pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const session = auth.ctx.session;
  const peran = session.peran;
  const username = session.username;

  return withTransaction<ApiEnvelope>(async (client) => {
    const anak: Array<{ username: string; nama_tampilan: string | null; jenjang_akun: string | null }> = [];

    if (peran === 'orang_tua') {
      const res = await client.query(
        `SELECT a.username, a.nama_tampilan, a.jenjang
           FROM wali_murid w
           JOIN akun a ON a.username = w.murid
          WHERE w.pemegang = $1
          ORDER BY a.username`,
        [username],
      );

      for (const row of res.rows as Array<{ username: string; nama_tampilan: string | null; jenjang: string | null }>) {
        anak.push({
          username: row.username,
          nama_tampilan: stringAtauNull(row.nama_tampilan),
          jenjang_akun: stringAtauNull(row.jenjang),
        });
      }
    } else if (peran === 'murid') {
      const res = await client.query(
        `SELECT username, nama_tampilan, jenjang FROM akun WHERE username = $1`,
        [username],
      );

      const row = res.rows[0] as { username: string; nama_tampilan: string | null; jenjang: string | null } | undefined;
      anak.push({
        username: row ? row.username : username,
        nama_tampilan: row ? stringAtauNull(row.nama_tampilan) : null,
        jenjang_akun: row ? stringAtauNull(row.jenjang) : null,
      });
    }

    const anakDenganLangganan = [];

    for (const a of anak) {
      const langganan = [];
      for (const jenjang of JENJANG_VALID) {
        const info = await statusLangganan(client, a.username, jenjang as Jenjang);
        langganan.push({
          jenjang,
          status: info.status,
          premium: info.premium,
          tka: info.tka,
          dalam_tenggang: info.dalam_tenggang,
          trial_tersisa_hari: info.trial_tersisa_hari,
          habis_pada: info.habis_pada,
        });
      }

      anakDenganLangganan.push({
        username: a.username,
        nama_tampilan: a.nama_tampilan,
        jenjang_akun: a.jenjang_akun,
        langganan,
      });
    }

    const harga = await bacaHargaPengaturan(client);

    return ok({
      switch: await bacaSwitchFitur(client),
      harga: harga.harga,
      tautan_bayar: harga.tautan_bayar,
      anak: anakDenganLangganan,
    });
  });
}

export async function adminPembayaranList(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const statusFilter = body.status;
  let status: string | null = null;

  if (statusFilter !== undefined && statusFilter !== null && statusFilter !== '') {
    if (
      statusFilter !== 'baru' &&
      statusFilter !== 'diproses' &&
      statusFilter !== 'diabaikan'
    ) {
      return err('VALIDATION', 'Status pembayaran tidak valid.');
    }
    status = statusFilter;
  }

  return withTransaction<ApiEnvelope>(async (client) => {
    const kolom = `id, ref_id, message_id, event, email_pembeli, nama_pembeli, produk,
                    jumlah_bayar, jumlah_terima, utm_content, status, username_murid,
                    jenjang, diproses_oleh, diproses_pada, dibuat_pada`;

    const res = status
      ? await client.query(
          `SELECT ${kolom}
             FROM pembayaran
            WHERE status = $1
            ORDER BY dibuat_pada DESC, id DESC
            LIMIT 100`,
          [status],
        )
      : await client.query(
          `SELECT ${kolom}
             FROM pembayaran
            ORDER BY dibuat_pada DESC, id DESC
            LIMIT 100`,
        );

    const angka = (v: unknown): number | null => {
      if (typeof v === 'string' && v.trim() !== '') {
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      }
      return angkaAtauNull(v);
    };

    const pembayaran = (res.rows as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id),
      ref_id: stringAtauNull(row.ref_id),
      message_id: stringAtauNull(row.message_id),
      event: stringAtauNull(row.event),
      email_pembeli: stringAtauNull(row.email_pembeli),
      nama_pembeli: stringAtauNull(row.nama_pembeli),
      produk: stringAtauNull(row.produk),
      jumlah_bayar: angka(row.jumlah_bayar),
      jumlah_terima: angka(row.jumlah_terima),
      utm_content: stringAtauNull(row.utm_content),
      status: stringAtauNull(row.status),
      username_murid: stringAtauNull(row.username_murid),
      jenjang: stringAtauNull(row.jenjang),
      diproses_oleh: stringAtauNull(row.diproses_oleh),
      diproses_pada: iso(row.diproses_pada as Date | string | null | undefined),
      dibuat_pada: iso(row.dibuat_pada as Date | string | null | undefined),
    }));

    return ok({ pembayaran });
  });
}

export async function adminPembayaranTandai(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const auth = await requireAuth(body, ['pemilik_admin']);
  if (!auth.ok) return err(auth.code, auth.message);

  const admin = auth.ctx.session.username;
  const idValue = body.id;
  const statusValue = body.status;
  const usernameMurid = body.username_murid;
  const jenjangValue = body.jenjang;

  if (typeof idValue !== 'number' || !Number.isInteger(idValue) || idValue <= 0) {
    return err('VALIDATION', 'ID pembayaran tidak valid.');
  }

  if (statusValue !== 'baru' && statusValue !== 'diproses' && statusValue !== 'diabaikan') {
    return err('VALIDATION', 'Status pembayaran tidak valid.');
  }

  let usernameBaru: string | null = null;
  if (usernameMurid !== undefined && usernameMurid !== null) {
    if (typeof usernameMurid !== 'string') {
      return err('VALIDATION', 'Username murid tidak valid.');
    }
    usernameBaru = usernameMurid.trim() === '' ? null : usernameMurid.trim();
  }

  let jenjangBaru: string | null = null;
  if (jenjangValue !== undefined && jenjangValue !== null) {
    if (!isJenjang(jenjangValue)) {
      return err('VALIDATION', 'Jenjang tidak valid.');
    }
    jenjangBaru = jenjangValue;
  }

  try {
    return await withTransaction<ApiEnvelope>(async (client) => {
      const res = await client.query(
        `UPDATE pembayaran
            SET status = $2,
                username_murid = COALESCE($3, username_murid),
                jenjang = COALESCE($4, jenjang),
                diproses_oleh = $5,
                diproses_pada = now()
          WHERE id = $1`,
        [idValue, statusValue, usernameBaru, jenjangBaru, admin],
      );

      if ((res.rowCount ?? 0) === 0) {
        return err('NOT_FOUND', 'Pembayaran tidak ditemukan.');
      }

      await auditTx(
        client,
        admin,
        'pembayaran_ditandai',
        `pembayaran ${idValue} ditandai ${statusValue} oleh ${admin}`,
      );

      return ok({ id: idValue, status: statusValue });
    });
  } catch (e) {
    const busy = busyError(e);
    if (busy) return busy;
    throw e;
  }
}

export async function simpanPembayaranLynk(payload: unknown): Promise<{ tersimpan: boolean }> {
  if (!isRecord(payload)) return { tersimpan: false };

  const data = isRecord(payload.data) ? payload.data : null;
  if (!data) return { tersimpan: false };

  const messageData = isRecord(data.message_data) ? data.message_data : null;
  if (!messageData) return { tersimpan: false };

  const refId = stringAtauNull(messageData.refId);
  if (!refId) return { tersimpan: false };

  const messageIdRaw = data.message_id;
  const messageId =
    typeof messageIdRaw === 'string'
      ? messageIdRaw
      : typeof messageIdRaw === 'number'
        ? String(messageIdRaw)
        : null;

  const event = stringAtauNull(payload.event);

  const customer = isRecord(messageData.customer) ? messageData.customer : null;
  const emailPembeli = customer ? stringAtauNull(customer.email) : null;
  const namaPembeli = customer ? stringAtauNull(customer.name) : null;

  const items = Array.isArray(messageData.items) ? messageData.items : [];
  const judul: string[] = [];
  let utmContent: string | null = null;

  for (const item of items) {
    if (!isRecord(item)) continue;

    const title = stringAtauNull(item.title);
    if (title) judul.push(title);

    if (utmContent === null && isRecord(item.utm_params)) {
      const u = stringAtauNull(item.utm_params.utm_content);
      if (u) utmContent = u;
    }
  }

  const produk = judul.length > 0 ? judul.join(', ') : null;

  const totals = isRecord(messageData.totals) ? messageData.totals : null;
  const jumlahBayar = totals ? angkaAtauNull(totals.customerPay) : null;
  const jumlahTerima = totals ? angkaAtauNull(totals.grandTotal) : null;

  let tersimpan = false;

  await withTransaction<void>(async (client) => {
    const res = await client.query(
      `INSERT INTO pembayaran (
         ref_id,
         message_id,
         event,
         email_pembeli,
         nama_pembeli,
         produk,
         jumlah_bayar,
         jumlah_terima,
         utm_content,
         status,
         payload,
         dibuat_pada
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, 'baru', $10::jsonb, now()
       )
       ON CONFLICT (ref_id) DO NOTHING
       RETURNING id`,
      [
        refId,
        messageId,
        event,
        emailPembeli,
        namaPembeli,
        produk,
        jumlahBayar,
        jumlahTerima,
        utmContent,
        JSON.stringify(payload),
      ],
    );

    if ((res.rowCount ?? 0) === 0) {
      return;
    }

    tersimpan = true;

    await auditTx(
      client,
      'sistem',
      'pembayaran_masuk',
      `pembayaran masuk ref ${refId}`,
    );
  });

  if (tersimpan) {
    try {
      await getEmailProvider().sendNotifikasiPembayaran({
        namaPembeli,
        emailPembeli,
        produk,
        jumlahBayar,
        utmContent,
      });
    } catch {
      // Kegagalan email tidak membatalkan pencatatan pembayaran.
    }
  }

  return { tersimpan };
}

export async function jalankanPengingatH3(): Promise<{ diperiksa: number; terkirim: number }> {
  return withTransaction<{ diperiksa: number; terkirim: number }>(async (client) => {
    const saklar = await bacaSwitchFitur(client);
    if (!saklar.custom && !saklar.uts && !saklar.uas && !saklar.tka) {
      return { diperiksa: 0, terkirim: 0 };
    }

    const res = await client.query(
      `SELECT l.username,
              l.jenjang,
              l.habis_pada,
              a.nama_tampilan AS nama_wali,
              a.email AS email_wali
         FROM langganan l
         JOIN wali_murid w ON w.murid = l.username
         JOIN akun a ON a.username = w.pemegang
        WHERE a.email IS NOT NULL
          AND a.email_terverifikasi = true
          AND l.habis_pada > now()
          AND l.habis_pada <= now() + interval '3 days'
          AND l.pengingat_h3_pada IS NULL
        ORDER BY l.habis_pada ASC`,
    );

    const unik = new Map<
      string,
      {
        username: string;
        jenjang: Jenjang;
        habisPada: string | null;
        namaWali: string | null;
        emailWali: string;
      }
    >();

    for (const row of res.rows as Array<{
      username: string;
      jenjang: string;
      habis_pada: Date | string | null;
      nama_wali: string | null;
      email_wali: string;
    }>) {
      if (!isJenjang(row.jenjang)) continue;

      const kunci = `${row.username}::${row.jenjang}`;
      if (unik.has(kunci)) continue;

      unik.set(kunci, {
        username: row.username,
        jenjang: row.jenjang,
        habisPada: iso(row.habis_pada),
        namaWali: stringAtauNull(row.nama_wali),
        emailWali: row.email_wali,
      });
    }

    let terkirim = 0;

    for (const item of unik.values()) {
      let sukses = false;

      try {
        const kirim = await getEmailProvider().sendPengingatLangganan({
          to: item.emailWali,
          namaWali: item.namaWali ?? 'Bapak/Ibu',
          usernameAnak: item.username,
          jenjang: item.jenjang,
          habisPada: item.habisPada ?? '',
        });
        sukses = kirim.ok;
      } catch {
        sukses = false;
      }

      if (!sukses) continue;

      await client.query(
        `UPDATE langganan
            SET pengingat_h3_pada = now()
          WHERE username = $1
            AND jenjang = $2`,
        [item.username, item.jenjang],
      );

      await auditTx(
        client,
        'sistem',
        'pengingat_h3',
        `pengingat H-3 terkirim untuk ${item.username} ${item.jenjang}`,
      );

      terkirim += 1;
    }

    return { diperiksa: unik.size, terkirim };
  });
}

export const langgananHandlers = {
  'langganan.status': langgananStatus,
  'langganan.info': langgananInfo,
  'admin.langganan.aktifkan': adminLanggananAktifkan,
  'admin.langganan.beriManual': adminLanggananBeriManual,
  'admin.langganan.cabutManual': adminLanggananCabutManual,
  'admin.pengaturan.ambil': adminPengaturanAmbil,
  'admin.pengaturan.ubah': adminPengaturanUbah,
  'admin.pembayaran.list': adminPembayaranList,
  'admin.pembayaran.tandai': adminPembayaranTandai,
};

export type LanggananAction = keyof typeof langgananHandlers;
