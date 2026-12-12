import { err, ok, type ApiEnvelope } from '../errors.ts';
import { query } from '../db.ts';

// Mode demo tanpa login (Slice 6, 12 Des 2026, brief Fase 2 §4.4 + §6.8).
// Handler ini SENGAJA tanpa auth: pengunjung belum punya akun. Yang dibuka
// hanya set demo terkunci (5 soal per mapel/ujian/TKA, salinan beku di
// tabel set_demo) — bank soal tidak pernah dibuka lewat jalur ini.
// Penilaian berjalan lokal di perangkat pengunjung; handler ini tidak
// menulis apa pun ke server.

const MAPEL_K4 = [
  'matematika',
  'bahasa-indonesia',
  'ipas',
  'pendidikan-pancasila',
  'teknologi-informasi-komunikasi',
  'pendidikan-agama-islam',
  'pjok',
  'seni',
  'bahasa-inggris',
];
const MAPEL_K6 = ['mtk', 'bi', 'ipas', 'pp', 'inggris', 'pai', 'pjok'];
const MODE_VALID = ['mapel', 'uts', 'uas', 'tka'];

function validasiSet(body: Record<string, unknown>): { jenjang: string; mode: string; mapel: string } | null {
  const jenjang = typeof body.jenjang === 'string' ? body.jenjang : '';
  const mode = typeof body.mode === 'string' ? body.mode : '';
  const mapel = typeof body.mapel === 'string' ? body.mapel : '';
  if (jenjang !== 'K4' && jenjang !== 'K6') return null;
  if (!MODE_VALID.includes(mode)) return null;
  if (jenjang === 'K4') {
    if (mode === 'tka') return null;
    if (!MAPEL_K4.includes(mapel)) return null;
  } else {
    if (!MAPEL_K6.includes(mapel)) return null;
    if (mode === 'tka' && mapel !== 'mtk' && mapel !== 'bi') return null;
  }
  return { jenjang, mode, mapel };
}

async function demoKatalog(): Promise<ApiEnvelope> {
  const res = await query<{ jenjang: string; mode: string; mapel: string; jumlah: number }>(
    `SELECT jenjang, mode, mapel, count(*)::int AS jumlah
     FROM set_demo
     GROUP BY jenjang, mode, mapel
     ORDER BY jenjang, mode, mapel`,
  );
  return ok({ sets: res.rows });
}

async function demoGetSet(body: Record<string, unknown>): Promise<ApiEnvelope> {
  const set = validasiSet(body);
  if (!set) return err('VALIDATION', 'Pilihan demo tidak valid.');
  const res = await query<{ snapshot: unknown; urutan: number }>(
    `SELECT snapshot, urutan FROM set_demo
     WHERE jenjang = $1 AND mode = $2 AND mapel = $3
     ORDER BY urutan`,
    [set.jenjang, set.mode, set.mapel],
  );
  if (res.rows.length === 0) {
    return err('DEMO_BELUM_ADA', 'Set demo ini belum tersedia. Coba pilihan lain, ya.');
  }
  return ok({
    jenjang: set.jenjang,
    mode: set.mode,
    mapel: set.mapel,
    soal: res.rows.map((r) => r.snapshot),
  });
}

export const demoHandlers = {
  'demo.katalog': demoKatalog,
  'demo.getSet': demoGetSet,
};

export type DemoAction = keyof typeof demoHandlers;
