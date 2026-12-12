import type { PoolClient } from 'pg';
import { auditTx } from './handlers/auth.ts';
import { bacaAksesJenjang } from './auth.ts';

export type Jenjang = 'K1' | 'K2' | 'K3' | 'K4' | 'K5' | 'K6';
export type StatusLangganan = 'trial' | 'aktif' | 'tenggang' | 'habis' | 'gratis';

export const TRIAL_HARI = 7; // keputusan Andri 10 Des 2026
export const TENGGANG_HARI = 3; // keputusan Andri 10 Des 2026
export const JENJANG_VALID: readonly Jenjang[] = [
  'K1',
  'K2',
  'K3',
  'K4',
  'K5',
  'K6',
];

const HARI_MS = 24 * 60 * 60 * 1000;

export interface StatusPremium {
  status: StatusLangganan;
  premium: boolean;
  via: 'manual' | 'trial' | 'langganan' | 'tenggang' | null;
  tka: boolean;
  dalam_tenggang: boolean;
  peringatan: string | null;
  trial_tersisa_hari: number | null;
  habis_pada: string | null;
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function iso(value: Date | string | null | undefined): string | null {
  const d = toDate(value);
  return d ? d.toISOString() : null;
}

function formatTanggalId(d: Date): string {
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(d);
}

function formatPeringatanTenggang(jenjang: Jenjang, habisPada: Date): string {
  const tanggal = formatTanggalId(new Date(habisPada.getTime() + TENGGANG_HARI * HARI_MS));
  return `Langganan Kelas ${jenjang.slice(1)} kamu habis ${tanggal}; kamu masih bisa memakai semua fitur selama 3 hari tenggang. Perpanjang sebelum ${tanggal} agar tidak terkunci.`;
}

/**
 * Status murni dari tanggal, tanpa menyentuh DB.
 * Urutan: paid aktif, trial, tenggang, habis, gratis.
 */
export function hitungStatus(
  row: {
    trial_habis: Date | string | null;
    habis_pada: Date | string | null;
    trial_used: boolean;
  } | null,
  sekarang: Date = new Date(),
): StatusLangganan {
  if (!row) return 'gratis';

  const now = sekarang.getTime();
  const habisPada = toDate(row.habis_pada);
  const trialHabis = toDate(row.trial_habis);

  // 1. Langganan berbayar aktif lebih dulu.
  if (habisPada && habisPada.getTime() > now) return 'aktif';

  // 2. Trial aktif.
  if (row.trial_used && trialHabis && trialHabis.getTime() > now) return 'trial';

  // 3. Masa tenggang 3 hari setelah habis berbayar.
  if (habisPada) {
    const tenggangSampai = new Date(habisPada.getTime() + TENGGANG_HARI * HARI_MS);
    if (tenggangSampai.getTime() > now) return 'tenggang';
  }

  // 4. Habis.
  if (habisPada || (row.trial_used && trialHabis)) return 'habis';

  return 'gratis';
}

function isManualAktif(
  manual: {
    tka: boolean;
    berlaku_sampai: Date | string | null;
    aktif: boolean;
    dicabut_pada: Date | string | null;
  } | undefined,
  now: number,
): boolean {
  if (!manual || !manual.aktif) return false;
  if (manual.dicabut_pada) return false;

  const berlaku = toDate(manual.berlaku_sampai);
  if (berlaku && berlaku.getTime() <= now) return false;

  return true;
}

/**
 * Baca status + hak premium seorang murid untuk satu jenjang.
 * Tidak mempercayai kolom langganan.status yang tersimpan; status selalu
 * dihitung ulang dengan hitungStatus().
 */
export async function statusLangganan(
  client: PoolClient,
  username: string,
  jenjang: Jenjang,
): Promise<StatusPremium> {
  const subRes = await client.query(
    `SELECT status,
            tka,
            trial_used,
            trial_mulai,
            trial_habis,
            mulai_pada,
            habis_pada
       FROM langganan
      WHERE username = $1
        AND jenjang = $2`,
    [username, jenjang],
  );

  const sub = subRes.rows[0] as
    | {
        status: string;
        tka: boolean;
        trial_used: boolean;
        trial_mulai: Date | string | null;
        trial_habis: Date | string | null;
        mulai_pada: Date | string | null;
        habis_pada: Date | string | null;
      }
    | undefined;

  const manualRes = await client.query(
    `SELECT tka,
            berlaku_sampai,
            aktif,
            dicabut_pada
       FROM akses_premium_manual
      WHERE username = $1
        AND jenjang = $2`,
    [username, jenjang],
  );

  const manual = manualRes.rows[0] as
    | {
        tka: boolean;
        berlaku_sampai: Date | string | null;
        aktif: boolean;
        dicabut_pada: Date | string | null;
      }
    | undefined;

  const now = Date.now();
  const status = hitungStatus(
    sub
      ? {
          trial_habis: sub.trial_habis,
          habis_pada: sub.habis_pada,
          trial_used: sub.trial_used,
        }
      : null,
    new Date(now),
  );

  const manualAktif = isManualAktif(manual, now);

  let premium = false;
  let via: StatusPremium['via'] = null;

  if (manualAktif) {
    premium = true;
    via = 'manual';
  } else if (status === 'aktif') {
    premium = true;
    via = 'langganan';
  } else if (status === 'trial') {
    premium = true;
    via = 'trial';
  } else if (status === 'tenggang') {
    premium = true;
    via = 'tenggang';
  }

  // TKA boleh bila:
  // - manual premium TKA aktif, ATAU
  // - trial K6 (KEPUTUSAN INTERPRETASI dispatcher 10 Des 2026), ATAU
  // - langganan K6 aktif/tenggang dengan flag tka = true.
  let tka = false;
  if (manualAktif && manual?.tka === true) tka = true;
  // KEPUTUSAN INTERPRETASI (dispatcher, 10 Des 2026): trial K6 mencakup TKA.
  if (jenjang === 'K6' && status === 'trial') tka = true;
  if (jenjang === 'K6' && (status === 'aktif' || status === 'tenggang') && sub?.tka === true) {
    tka = true;
  }

  const dalamTenggang = status === 'tenggang';
  const peringatan = dalamTenggang && sub?.habis_pada
    ? formatPeringatanTenggang(jenjang, new Date(toDate(sub.habis_pada)!.getTime()))
    : null;

  let trialTersisaHari: number | null = null;
  if (status === 'trial') {
    const trialHabis = toDate(sub?.trial_habis);
    if (trialHabis) {
      trialTersisaHari = Math.max(1, Math.ceil((trialHabis.getTime() - now) / HARI_MS));
    }
  }

  return {
    status,
    premium,
    via,
    tka,
    dalam_tenggang: dalamTenggang,
    peringatan,
    trial_tersisa_hari: trialTersisaHari,
    habis_pada: iso(sub?.habis_pada),
  };
}

/**
 * Titik penegakan gating.
 *
 * Dipanggil handler berbayar SETELAH requireAuth, SEBELUM logika bisnis,
 * DI DALAM transaksi handler yang sama.
 *
 * Aturan:
 * - Flag manual aktif -> boleh.
 * - Langganan trial/aktif/tenggang -> boleh.
 * - Tidak ada baris ATAU ada baris dengan trial_used = false -> auto-start trial
 *   7 hari, audit trial_mulai satu kali, lalu boleh.
 * - Selain itu -> tidak boleh.
 *
 * Keamanan balapan:
 * - Baris langganan yang ada dikunci dengan SELECT ... FOR UPDATE.
 * - Bila baris tidak ada, INSERT memakai ON CONFLICT DO NOTHING agar tidak
 *   membuat dua trial untuk username + jenjang yang sama.
 */
export async function butuhPremium(
  client: PoolClient,
  username: string,
  jenjang: Jenjang,
  opts?: { tka?: boolean; fitur?: FiturBerbayar },
): Promise<{ boleh: boolean; info: StatusPremium; trial_dimulai: boolean }> {
  const needTka = opts?.tka === true;
  let trialDimulai = false;

  // Switch fitur mati = gratis untuk semua; jangan memulai trial.
  if (opts?.fitur) {
    const switchFitur = await bacaSwitchFitur(client);
    if (!switchFitur[opts.fitur]) {
      return {
        boleh: true,
        info: await statusLangganan(client, username, jenjang),
        trial_dimulai: false,
      };
    }
  }

  // Kunci baris bila sudah ada.
  const lockRes = await client.query(
    `SELECT trial_used
       FROM langganan
      WHERE username = $1
        AND jenjang = $2
      FOR UPDATE`,
    [username, jenjang],
  );

  const rowAda = (lockRes.rowCount ?? 0) > 0;
  const trialSudahDipakai = rowAda && lockRes.rows[0].trial_used === true;

  let info = await statusLangganan(client, username, jenjang);

  if (info.premium) {
    const boleh = !needTka || info.tka;
    return { boleh, info, trial_dimulai: false };
  }

  // Trial sudah pernah dipakai dan tidak ada langganan aktif/tenggang.
  if (trialSudahDipakai) {
    return { boleh: false, info, trial_dimulai: false };
  }

  // Auto-start trial.
  const mulai = new Date();
  const habis = new Date(mulai.getTime() + TRIAL_HARI * HARI_MS);

  if (rowAda) {
    await client.query(
      `UPDATE langganan
          SET trial_used = true,
              trial_mulai = $3,
              trial_habis = $4,
              status = 'trial',
              sumber = 'trial',
              diperbarui_pada = now()
        WHERE username = $1
          AND jenjang = $2`,
      [username, jenjang, mulai, habis],
    );

    await auditTx(
      client,
      username,
      'trial_mulai',
      `trial ${jenjang} untuk ${username}`,
    );
    trialDimulai = true;
  } else {
    const insertRes = await client.query(
      `INSERT INTO langganan (
         username,
         jenjang,
         status,
         tka,
         trial_used,
         trial_mulai,
         trial_habis,
         sumber,
         dibuat_pada,
         diperbarui_pada
       ) VALUES (
         $1,
         $2,
         'trial',
         false,
         true,
         $3,
         $4,
         'trial',
         now(),
         now()
       )
       ON CONFLICT (username, jenjang) DO NOTHING`,
      [username, jenjang, mulai, habis],
    );

    if ((insertRes.rowCount ?? 0) > 0) {
      await auditTx(
        client,
        username,
        'trial_mulai',
        `trial ${jenjang} untuk ${username}`,
      );
      trialDimulai = true;
    }
  }

  info = await statusLangganan(client, username, jenjang);
  const boleh = !needTka || info.tka;

  return { boleh, info, trial_dimulai: trialDimulai };
}

export type FiturBerbayar = 'custom' | 'uts' | 'uas' | 'tka';

export async function bacaSwitchFitur(
  client: PoolClient,
): Promise<Record<FiturBerbayar, boolean>> {
  const hasil: Record<FiturBerbayar, boolean> = {
    custom: false,
    uts: false,
    uas: false,
    tka: false,
  };

  try {
    const res = await client.query(
      `SELECT kunci, nilai
         FROM pengaturan
        WHERE kunci IN (
          'switch_custom',
          'switch_uts',
          'switch_uas',
          'switch_tka'
        )`,
    );

    for (const row of res.rows) {
      if (row.nilai !== true) continue;

      switch (row.kunci) {
        case 'switch_custom':
          hasil.custom = true;
          break;
        case 'switch_uts':
          hasil.uts = true;
          break;
        case 'switch_uas':
          hasil.uas = true;
          break;
        case 'switch_tka':
          hasil.tka = true;
          break;
      }
    }

    return hasil;
  } catch {
    // Tabel pengaturan belum ada / migrasi belum diterapkan: gagal-aman = gratis.
    return { custom: false, uts: false, uas: false, tka: false };
  }
}

export function fiturBerbayarLatihan(
  mode: string,
  jumlahBabTopik: number,
): FiturBerbayar | null {
  // Batas gratis/berbayar: satu bab/topik gratis; campur lebih dari satu bab/topik berbayar.
  // Preset UTS/UAS berbayar; mode ''/'per-bab'/'perbab' (jalur gratis
  // per-bab; frontend K6 mengirim 'perbab') tidak memulai trial.
  if (mode.startsWith('uts-')) return 'uts';
  if (mode.startsWith('uas-')) return 'uas';
  if (mode !== '' && mode !== 'per-bab' && mode !== 'perbab') return 'custom';
  if (jumlahBabTopik > 1) return 'custom';
  return null;
}

export function perluPremiumLatihan(mode: string, jumlahBabTopik: number): boolean {
  return fiturBerbayarLatihan(mode, jumlahBabTopik) !== null;
}

// ============================================================
// Kunci jenjang anak (Slice 5, 12 Des 2026)
// Akun murid berjenjang hanya membuka jenjang itu; NULL = bebas
// (akun lama). Keputusan Andri: jenjang lain tetap tampil, diklik
// muncul pesan hubungi wali.
// ============================================================
export const PESAN_JENJANG_TERKUNCI =
  'Jenjang ini belum dibuka untuk akunmu. Minta wali mengubah jenjang di tab Akun anak.';

export function jenjangTerbuka(
  jenjangAkun: string | null | undefined,
  jenjangWajib: Jenjang,
  daftarTerbuka?: string[] | null,
): boolean {
  // Kontrol pemilik: daftar jenjang terbuka mengalahkan jenjang utama.
  if (Array.isArray(daftarTerbuka)) return daftarTerbuka.includes(jenjangWajib);
  if (!jenjangAkun) return true;
  return jenjangAkun === jenjangWajib;
}

/** true bila murid boleh membuka jenjang ini. */
export async function bolehJenjang(
  username: string,
  jenjangWajib: Jenjang,
): Promise<boolean> {
  const akses = await bacaAksesJenjang(username);
  return jenjangTerbuka(akses.jenjang, jenjangWajib, akses.jenjang_terbuka);
}
