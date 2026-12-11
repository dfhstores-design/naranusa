// Tipe data untuk tabel-tabel fase 2 model data (migrasi 0007).
// Semua tipe hanya menggunakan sintaks TypeScript erasable (interface + const).
// Tidak ada import DB atau logika query.

export const TIPE_KOMUNITAS = ['yayasan', 'sekolah', 'komunitas'] as const;
export type TipeKomunitas = (typeof TIPE_KOMUNITAS)[number];

export const STATUS_PENGAJUAN_KOMUNITAS = [
  'menunggu',
  'disetujui',
  'ditolak',
  'dicabut',
] as const;
export type StatusPengajuanKomunitas = (typeof STATUS_PENGAJUAN_KOMUNITAS)[number];

export const JENJANG_SET_DEMO = ['K4', 'K6'] as const;
export type JenjangSetDemo = (typeof JENJANG_SET_DEMO)[number];

export const MODE_SET_DEMO = ['mapel', 'uts', 'uas', 'tka'] as const;
export type ModeSetDemo = (typeof MODE_SET_DEMO)[number];

export const STATUS_LANGGANAN_INSTITUSI = ['aktif', 'habis'] as const;
export type StatusLanggananInstitusi = (typeof STATUS_LANGGANAN_INSTITUSI)[number];

export const KOMUNITAS_YAYASAN_LIBERKAMU = 'yayasan-liberkamu';

/** Catatan persetujuan wali/murid terhadap kebijakan versi tertentu. */
export interface CatatanPersetujuan {
  id: number;
  pemegang: string;
  murid: string;
  versi_kebijakan: string | null;
  tujuan: unknown | null;
  disetujui_pada: string;
  ditarik_pada: string | null;
}

/** Komunitas yayasan, sekolah, atau komunitas umum. */
export interface Komunitas {
  id: string;
  nama: string;
  tipe: TipeKomunitas;
  kontak: string | null;
  dibuat_pada: string;
}

/** Keanggotaan seorang pemegang akun dalam suatu komunitas. */
export interface AnggotaKomunitas {
  komunitas_id: string;
  pemegang: string;
  diberikan_oleh: string;
  diberikan_pada: string;
  dicabut_oleh: string | null;
  dicabut_pada: string | null;
  aktif: boolean;
}

/** Pengajuan bergabung ke komunitas oleh pemegang. */
export interface PengajuanKomunitas {
  id: number;
  pemegang: string;
  komunitas_id: string;
  status: StatusPengajuanKomunitas;
  diajukan_pada: string;
  diputuskan_oleh: string | null;
  diputuskan_pada: string | null;
  catatan: string | null;
}

/** Tautan guru ke komunitas. */
export interface GuruKomunitas {
  komunitas_id: string;
  guru: string;
  ditautkan_oleh: string;
  ditautkan_pada: string;
  dilepas_pada: string | null;
}

/** Set demo untuk jenjang & mode tertentu, menyimpan snapshot soal. */
export interface SetDemo {
  id: number;
  jenjang: JenjangSetDemo;
  mode: ModeSetDemo;
  mapel: string | null;
  snapshot: unknown;
  soal_id_terpilih: string | null;
  urutan: number;
  dibuat_pada: string;
}

/** Langganan institusi/komunitas. */
export interface LanggananInstitusi {
  id: number;
  komunitas_id: string;
  tipe: string | null;
  status: StatusLanggananInstitusi;
  mulai_pada: string | null;
  habis_pada: string | null;
  dibuat_pada: string;
  diperbarui_pada: string;
}
