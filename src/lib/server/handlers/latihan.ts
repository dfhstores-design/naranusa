import { err, ok, type ApiEnvelope } from '../errors.ts';
import { query, withTransaction } from '../db.ts';
import { requireAuth } from '../auth.ts';
import { bolehJenjang, butuhPremium, fiturBerbayarLatihan, perluPremiumLatihan, PESAN_JENJANG_TERKUNCI } from '../premium.ts';
import { SUBJECT_IDS, TOPICS } from '../data/topics.ts';

// ========== Tipe internal ==========

type BankK4Row = {
  id: string;
  subject_id: string;
  topic_id: string;
  type: string;
  stem: string;
  choices: unknown;
  answer_index: number | null;
  explanation: string | null;
  source_ids: unknown;
  source_locator: string | null;
  cp_ref: string | null;
  atp_goal_id: string | null;
  difficulty: string | null;
  version: number | null;
  cluster: string | null;
  answer_text: string | null;
  alternatives: unknown;
  learner_availability: string | null;
  review_status: string | null;
};

type SoalItemK4 = {
  row: BankK4Row;
  type: 'multiple-choice' | 'isian';
  cluster: string;
};

type SlotBankK4 = {
  pg: SoalItemK4[];
  isian: SoalItemK4[];
  pgErlangga: SoalItemK4[];
  isianErlangga: SoalItemK4[];
};

type BankData = {
  perTopik: Record<string, SlotBankK4>;
  topicAda: Record<string, boolean>;
};

type ModeRow = {
  mode: string;
  topicIds: string[];
  terurai: { topicId: string; filter: string }[];
};

type TopikOutput = {
  topicId: string;
  title: string;
  jumlahPg: number;
  jumlahIsian: number;
};

type BabOutput = {
  bab: string;
  chapter: string;
  topik: TopikOutput[];
  jumlahPg: number;
  jumlahIsian: number;
};

type ModeOutput = {
  id: string;
  label: string;
  topicIds: string[];
  jumlahPg: number;
  jumlahIsian: number;
};

type SoalProyeksiK4 = {
  id: string;
  subjectId: string;
  topicId: string;
  stem: string;
  sourceIds: string[];
  sourceLocator: string;
  cp_ref: string;
  atp_goal_id: string;
  difficulty: string;
  version: number;
  type: 'multiple-choice' | 'isian';
  choices?: string[] | null;
};

type SoalPaketK4 = {
  id: string;
  subjectId: string;
  topicId: string;
  stem: string;
  sourceIds: string[];
  sourceLocator: string;
  cp_ref: string;
  atp_goal_id: string;
  difficulty: string;
  version: number;
  type: 'multiple-choice' | 'isian';
  choices?: string[];
};

type PerTopikAgg = {
  topicId: string;
  subjectId?: string;
  benar: number;
  total: number;
  waktuTotal: number;
  jumlahWaktu: number;
};

type HasilKumpulK4 = {
  id: string;
  topicId: string;
  benar: boolean;
  kunci: string;
  pembahasan: string;
  jawabanmu: string | null;
  detik: number | null;
};

type PerTopikKumpulK4 = {
  topicId: string;
  title: string;
  benar: number;
  total: number;
  rataDetikPerSoal: number | null;
};

type PerJenis = {
  pg: { benar: number; total: number };
  isian: { benar: number; total: number };
};

// ========== Helper murni bersama (diekspor) ==========

export function normalizeIsianJawaban(s: string): string {
  if (typeof s !== 'string') return '';
  const t = s.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!t) return '';
  const fracMatch = t.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fracMatch) {
    const pemb = Number(fracMatch[1]);
    const peny = Number(fracMatch[2]);
    if (peny !== 0) {
      return String(pemb / peny);
    }
  }
  if (t.includes(',')) {
    return t.replace(/\./g, '').replace(/,/g, '.');
  }
  if (t.includes('.')) {
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
      return t.replace(/\./g, '');
    }
  }
  return t;
}

function isianSama(a: string, b: string): boolean {
  if (!b) return false;
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na === nb;
  return a === b;
}

export function isianJawabanBenar(
  jawabanAnak: string,
  kunci: string,
  alternatif: string[]
): boolean {
  const jaw = normalizeIsianJawaban(jawabanAnak);
  if (!jaw) return false;
  const alts = Array.isArray(alternatif) ? alternatif : [];
  const kunciN = normalizeIsianJawaban(kunci);
  if (isianSama(jaw, kunciN)) return true;
  for (const alt of alts) {
    if (isianSama(jaw, normalizeIsianJawaban(alt))) return true;
  }
  return false;
}

export function parseChoices(v: unknown): string[] | null {
  try {
    const arr = typeof v === 'string' ? JSON.parse(v) : v;
    if (!Array.isArray(arr) || arr.length !== 4) return null;
    return arr.map((c) => String(c));
  } catch {
    return null;
  }
}

export function parseAlternatives(s: string): string[] {
  if (!s) return [];
  let arr: unknown;
  try {
    arr = JSON.parse(s);
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item === 'string') out.push(item);
  }
  return out;
}

export function parseSourceIds(v: unknown): string[] {
  try {
    const arr = typeof v === 'string' ? JSON.parse(v) : v;
    if (!Array.isArray(arr)) return [];
    return arr.map((c) => String(c));
  } catch {
    return [];
  }
}

export function shuffleArray<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}

export function normalisasiDurasiDetik(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 86400) return null;
  return v;
}

export function normalisasiWaktu(
  w: unknown,
  durasiDetik: number | null
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!w || typeof w !== 'object' || Array.isArray(w)) return out;
  for (const [k, v] of Object.entries(w)) {
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    if (v < 0 || v > 86400) continue;
    if (durasiDetik !== null && v > durasiDetik) continue;
    out[k] = v;
  }
  return out;
}

export function ambilDetik(
  waktuMap: Record<string, number> | null,
  id: string
): number | null {
  if (!waktuMap) return null;
  if (waktuMap[id] === undefined) return null;
  return waktuMap[id];
}

export function proyeksikanSoalK4(
  item: { row: BankK4Row; type: 'multiple-choice' | 'isian' }
): SoalProyeksiK4 {
  const r = item.row;
  const base: SoalProyeksiK4 = {
    id: r.id,
    subjectId: r.subject_id,
    topicId: r.topic_id,
    stem: r.stem,
    sourceIds: parseSourceIds(r.source_ids),
    sourceLocator: r.source_locator ?? '',
    cp_ref: r.cp_ref ?? '',
    atp_goal_id: r.atp_goal_id ?? '',
    difficulty: r.difficulty ?? '',
    version: Number(r.version) || 1,
    type: item.type,
  };
  if (item.type === 'multiple-choice') {
    base.choices = parseChoices(r.choices);
  }
  return base;
}

export function judulTopik(subjectId: string, topicId: string): string {
  const t = TOPICS.find((x) => x.subjectId === subjectId && x.id === topicId);
  return t ? t.title : topicId;
}

// ========== Helper internal ==========

function normalizeCluster(v: unknown): string {
  const s = String(v ?? '').trim().toLowerCase();
  if (s === '') return 'bebas';
  return s;
}

async function bacaBankK4(subjectId: string): Promise<BankData> {
  const res = await query<BankK4Row>(
    `SELECT id, subject_id, topic_id, type, stem, choices, answer_index, explanation,
            source_ids, source_locator, cp_ref, atp_goal_id, difficulty, version,
            cluster, answer_text, alternatives, learner_availability, review_status
     FROM bank_soal
     WHERE subject_id = $1
       AND learner_availability = 'available'
       AND (review_status IS NULL OR review_status <> 'rejected')
       AND topic_id <> '' AND topic_id IS NOT NULL
       AND type IN ('multiple-choice', 'isian')`,
    [subjectId]
  );
  const bank: BankData = { perTopik: {}, topicAda: {} };
  for (const row of res.rows) {
    const topicId = row.topic_id;
    if (!bank.perTopik[topicId]) {
      bank.perTopik[topicId] = { pg: [], isian: [], pgErlangga: [], isianErlangga: [] };
    }
    const cluster = normalizeCluster(row.cluster);
    if (row.type === 'multiple-choice') {
      const choices = parseChoices(row.choices);
      if (!choices) continue;
      const item: SoalItemK4 = { row, type: 'multiple-choice', cluster };
      bank.perTopik[topicId].pg.push(item);
      if (cluster === 'erlangga') bank.perTopik[topicId].pgErlangga.push(item);
    } else if (row.type === 'isian') {
      const item: SoalItemK4 = { row, type: 'isian', cluster };
      bank.perTopik[topicId].isian.push(item);
      if (cluster === 'erlangga') bank.perTopik[topicId].isianErlangga.push(item);
    }
    bank.topicAda[topicId] = true;
  }
  return bank;
}

async function bacaModeK4(subjectId: string): Promise<ModeRow[]> {
  const res = await query<{ mode: string; topik_id_daftar: unknown }>(
    `SELECT mode, topik_id_daftar FROM latihan_mode WHERE mapel = $1`,
    [subjectId]
  );
  const out: ModeRow[] = [];
  for (const row of res.rows) {
    const modeId = row.mode.trim();
    if (!modeId) continue;
    const topicIds: string[] = [];
    const terurai: { topicId: string; filter: string }[] = [];
    let daftar: unknown[] = [];
    if (row.topik_id_daftar !== null && row.topik_id_daftar !== undefined) {
      if (Array.isArray(row.topik_id_daftar)) {
        daftar = row.topik_id_daftar as unknown[];
      } else if (typeof row.topik_id_daftar === 'string') {
        try {
          const parsed = JSON.parse(row.topik_id_daftar);
          if (Array.isArray(parsed)) daftar = parsed as unknown[];
        } catch {
          daftar = [];
        }
      }
    }
    for (const rawItem of daftar) {
      const raw = String(rawItem).trim();
      if (!raw) continue;
      const sep = raw.indexOf('~');
      const topicId = sep >= 0 ? raw.substring(0, sep).trim() : raw;
      const filter = sep >= 0 ? raw.substring(sep + 1) : '';
      if (!topicId) continue;
      topicIds.push(raw);
      terurai.push({ topicId, filter });
    }
    out.push({ mode: modeId, topicIds, terurai });
  }
  return out;
}

async function riwayatSudahBenar(
  username: string,
  topicId: string
): Promise<string[]> {
  try {
    const res = await query<{ question_id: string }>(
      `WITH ranked AS (
         SELECT question_id, benar, dijawab_pada, id,
                ROW_NUMBER() OVER (PARTITION BY question_id ORDER BY dijawab_pada DESC, id DESC) AS rn
         FROM riwayat_jawaban
         WHERE username = $1 AND topic_id = $2
       )
       SELECT question_id
       FROM ranked
       WHERE rn = 1 AND benar = true
       ORDER BY dijawab_pada ASC, id ASC`,
      [username, topicId]
    );
    return res.rows.map((r) => r.question_id);
  } catch {
    return [];
  }
}

async function bacaSoalByIds(ids: string[]): Promise<Map<string, BankK4Row>> {
  if (ids.length === 0) return new Map();
  const res = await query<BankK4Row>(
    `SELECT id, subject_id, topic_id, type, stem, choices, answer_index, explanation,
            source_ids, source_locator, cp_ref, atp_goal_id, difficulty, version,
            cluster, answer_text, alternatives, learner_availability, review_status
     FROM bank_soal
     WHERE id = ANY($1::text[])`,
    [ids]
  );
  const map = new Map<string, BankK4Row>();
  for (const row of res.rows) {
    if (!map.has(row.id)) map.set(row.id, row);
  }
  return map;
}

function kuotaStrata(jumlah: number, n: number): number[] {
  const hasil: number[] = [];
  if (n <= 0) return hasil;
  const dasar = Math.floor(jumlah / n);
  const sisa = jumlah - dasar * n;
  for (let i = 0; i < n; i++) {
    hasil.push(dasar + (i < sisa ? 1 : 0));
  }
  return hasil;
}

function labelMode(modeId: string): string {
  const m = modeId.toLowerCase();
  if (m === 'uts-ganjil') return 'UTS Ganjil';
  if (m === 'uas-ganjil') return 'UAS Ganjil';
  if (m === 'uts-genap') return 'UTS Genap';
  if (m === 'uas-genap') return 'UAS Genap';
  return '';
}

function bangunDaftarTopikK4(
  subjectId: string,
  bank: BankData,
  modeRows: ModeRow[]
): { bab: BabOutput[]; mode: ModeOutput[] } {
  const topikSubject = TOPICS.filter((t) => t.subjectId === subjectId);
  const topikById: Record<string, (typeof TOPICS)[number]> = {};
  for (const t of topikSubject) topikById[t.id] = t;

  const perChapter: Record<string, (typeof TOPICS)[number][]> = {};
  const urutanChapter: string[] = [];
  for (const t of topikSubject) {
    if (!perChapter[t.chapter]) {
      perChapter[t.chapter] = [];
      urutanChapter.push(t.chapter);
    }
    perChapter[t.chapter].push(t);
  }

  const babOut: BabOutput[] = [];
  for (const chapter of urutanChapter) {
    const topikList = perChapter[chapter];
    const entriTopik: TopikOutput[] = [];
    let sumPg = 0;
    let sumIsian = 0;
    for (const tp of topikList) {
      const slot = bank.perTopik[tp.id];
      const pgN = slot ? slot.pg.length : 0;
      const isianN = slot ? slot.isian.length : 0;
      sumPg += pgN;
      sumIsian += isianN;
      entriTopik.push({
        topicId: tp.id,
        title: tp.title,
        jumlahPg: pgN,
        jumlahIsian: isianN,
      });
    }
    if (sumPg + sumIsian > 0) {
      babOut.push({
        bab: chapter,
        chapter: chapter,
        topik: entriTopik,
        jumlahPg: sumPg,
        jumlahIsian: sumIsian,
      });
    }
  }

  const modeOut: ModeOutput[] = [];
  const lowerFilter = (s: string) => s.toLowerCase();
  for (const mr of modeRows) {
    const terurai = mr.terurai || [];
    const ids: string[] = [];
    let mp = 0;
    let mi = 0;
    for (const ent of terurai) {
      const tid = ent.topicId;
      if (!topikById[tid]) continue;
      ids.push(ent.filter ? ent.topicId + '~' + ent.filter : ent.topicId);
      const s2 = bank.perTopik[tid];
      if (!s2) continue;
      if (ent.filter) {
        const fLow = lowerFilter(ent.filter);
        const rowMatches = (item: SoalItemK4) => {
          try {
            return lowerFilter(String(item.row.source_locator ?? '')).includes(fLow);
          } catch {
            return false;
          }
        };
        for (const pe of s2.pgErlangga) if (rowMatches(pe)) mp++;
        for (const ie of s2.isianErlangga) if (rowMatches(ie)) mi++;
      } else {
        mp += s2.pgErlangga.length;
        mi += s2.isianErlangga.length;
      }
    }
    modeOut.push({
      id: mr.mode,
      label: labelMode(mr.mode),
      topicIds: ids,
      jumlahPg: mp,
      jumlahIsian: mi,
    });
  }

  return { bab: babOut, mode: modeOut };
}

// ========== Handler K4 ==========

export async function latihanGetTopikK4(
  body: Record<string, unknown>
): Promise<ApiEnvelope> {
  const authResult = await requireAuth(body, ['murid']);
  if (!authResult.ok) return err(authResult.code, authResult.message);
  if (!(await bolehJenjang(authResult.ctx.session.username, 'K4'))) {
    return err('FORBIDDEN', PESAN_JENJANG_TERKUNCI);
  }

  const subjectId = body.subjectId;
  if (typeof subjectId !== 'string' || !SUBJECT_IDS.includes(subjectId)) {
    return err('VALIDATION', 'subjectId tidak valid.');
  }

  const bank = await bacaBankK4(subjectId);
  const modeRows = await bacaModeK4(subjectId);
  const built = bangunDaftarTopikK4(subjectId, bank, modeRows);

  if (built.bab.length === 0) {
    return err('LATIHAN_BELUM_ADA', 'Belum ada soal untuk mata pelajaran ini.');
  }

  return ok({ subjectId, bab: built.bab, mode: built.mode });
}

export async function latihanGetPaketK4(
  body: Record<string, unknown>
): Promise<ApiEnvelope> {
  const authResult = await requireAuth(body, ['murid']);
  if (!authResult.ok) return err(authResult.code, authResult.message);
  if (!(await bolehJenjang(authResult.ctx.session.username, 'K4'))) {
    return err('FORBIDDEN', PESAN_JENJANG_TERKUNCI);
  }
  const username = authResult.ctx.session.username;

  const subjectId = body.subjectId;
  if (typeof subjectId !== 'string' || !SUBJECT_IDS.includes(subjectId)) {
    return err('VALIDATION', 'subjectId tidak valid.');
  }

  const jumlah = Number(body.jumlah);
  if (jumlah !== 10 && jumlah !== 15 && jumlah !== 20) {
    return err('VALIDATION', 'jumlah harus 10, 15, atau 20.');
  }

  const topicIds = body.topicIds;
  if (!Array.isArray(topicIds) || topicIds.length === 0) {
    return err('VALIDATION', 'topicIds wajib berisi minimal satu topicId.');
  }

  const topikSubject = TOPICS.filter((t) => t.subjectId === subjectId);
  const topikSet = new Set(topikSubject.map((t) => t.id));

  const topicIdsEcho: string[] = [];
  const entriDiminta: { topicId: string; filter: string; raw: string }[] = [];
  const seenKey = new Set<string>();

  for (const rawItem of topicIds) {
    const raw = String(rawItem ?? '').trim();
    if (!raw) {
      return err(
        'VALIDATION',
        'topicIds mengandung topik tidak valid untuk subjectId ini.'
      );
    }
    const sep = raw.indexOf('~');
    const topicId = sep >= 0 ? raw.substring(0, sep).trim() : raw;
    const filter = sep >= 0 ? raw.substring(sep + 1) : '';
    if (!topicId || !topikSet.has(topicId)) {
      return err(
        'VALIDATION',
        'topicIds mengandung topik tidak valid untuk subjectId ini.'
      );
    }
    const key = topicId + '\u0001' + filter.toLowerCase();
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    entriDiminta.push({ topicId, filter, raw });
    topicIdsEcho.push(raw);
  }
  if (entriDiminta.length === 0) {
    return err('VALIDATION', 'topicIds wajib berisi minimal satu topicId.');
  }

  let mode = '';
  if (body.mode !== undefined && body.mode !== null && body.mode !== '') {
    const m = String(body.mode).toLowerCase();
    if (
      m !== 'uts-ganjil' &&
      m !== 'uas-ganjil' &&
      m !== 'uts-genap' &&
      m !== 'uas-genap'
    ) {
      return err('VALIDATION', 'mode tidak valid.');
    }
    mode = m;
  }
  const filterErlangga = mode !== '';

  const topikDistinct = new Set(entriDiminta.map((ent) => ent.topicId));
  const fitur = fiturBerbayarLatihan(mode, topikDistinct.size);
  if (fitur) {
    const gate = await withTransaction(async (client) =>
      butuhPremium(client, username, 'K4', { fitur }),
    );
    if (!gate.boleh) {
      return err(
        'PREMIUM_REQUIRED',
        'Fitur ini berbayar untuk Kelas 4. Masa trial 7 hari kamu sudah habis \u2014 minta wali untuk berlangganan.',
      );
    }
  }

  const bank = await bacaBankK4(subjectId);

  const sudahBenarMap: Record<string, string[]> = {};
  for (const ent of entriDiminta) {
    const tidK = ent.topicId;
    if (!sudahBenarMap[tidK]) {
      const arr = await riwayatSudahBenar(username, tidK);
      sudahBenarMap[tidK] = arr;
    }
  }

  type PoolItemK4 = {
    row: BankK4Row;
    type: 'multiple-choice' | 'isian';
    id: string;
  };
  type PickedItemK4 = PoolItemK4 & { topicId: string };
  type StrataPoolK4 = {
    topicId: string;
    filter: string;
    items: PoolItemK4[];
  };

  const strataFresh: StrataPoolK4[] = [];
  const strataBenar: StrataPoolK4[] = [];
  const strataUrutan: string[] = [];

  for (const ent of entriDiminta) {
    const tpId = ent.topicId;
    const filtLow = ent.filter.toLowerCase();
    const slot =
      bank.perTopik[tpId] ??
      ({ pg: [], isian: [], pgErlangga: [], isianErlangga: [] } as SlotBankK4);
    const srcPg = filterErlangga ? slot.pgErlangga : slot.pg;
    const srcIsian = filterErlangga ? slot.isianErlangga : slot.isian;
    const combined: PoolItemK4[] = [];
    const locatorOf = (item: SoalItemK4) =>
      String(item.row.source_locator ?? '').toLowerCase();

    for (const item of srcPg) {
      if (filtLow && !locatorOf(item).includes(filtLow)) continue;
      combined.push({ row: item.row, type: 'multiple-choice', id: item.row.id });
    }
    for (const item of srcIsian) {
      if (filtLow && !locatorOf(item).includes(filtLow)) continue;
      combined.push({ row: item.row, type: 'isian', id: item.row.id });
    }

    const sudahSet = new Map<string, number>();
    const sb = sudahBenarMap[tpId] || [];
    sb.forEach((id, idx) => sudahSet.set(id, idx));

    const freshItems: PoolItemK4[] = [];
    const benarItems: PoolItemK4[] = [];
    for (const item of combined) {
      if (sudahSet.has(item.id)) {
        benarItems.push(item);
      } else {
        freshItems.push(item);
      }
    }

    const shuffledFresh = shuffleArray(freshItems);
    const sortedBenar = [...benarItems].sort((a, b) => {
      const ia = sudahSet.get(a.id);
      const ib = sudahSet.get(b.id);
      if (ia === undefined) return 1;
      if (ib === undefined) return -1;
      return ia - ib;
    });

    strataFresh.push({ topicId: tpId, filter: filtLow, items: shuffledFresh });
    strataBenar.push({ topicId: tpId, filter: filtLow, items: sortedBenar });
    strataUrutan.push(tpId);
  }

  const nStrata = strataUrutan.length;
  const kuota = kuotaStrata(jumlah, nStrata);
  const targetIsian = Math.min(Math.floor(jumlah / 3), 5);

  const pushedItems: PickedItemK4[] = [];
  const used = new Set<string>();
  let totalIsianDiambil = 0;

  function pushItem(item: PickedItemK4): boolean {
    if (pushedItems.length >= jumlah) return false;
    if (used.has(item.id)) return false;
    used.add(item.id);
    pushedItems.push(item);
    if (item.type === 'isian') totalIsianDiambil++;
    return true;
  }

  // Fase A: ambil isian fresh dari tiap strata (rondaan adil).
  let putar = 0;
  while (
    totalIsianDiambil < targetIsian &&
    putar < targetIsian &&
    pushedItems.length < jumlah
  ) {
    let adaAmbil = false;
    for (
      let sIdx = 0;
      sIdx < nStrata &&
      totalIsianDiambil < targetIsian &&
      pushedItems.length < jumlah;
      sIdx++
    ) {
      const sf = strataFresh[sIdx];
      for (let xi = 0; xi < sf.items.length; xi++) {
        const it = sf.items[xi];
        if (it.type !== 'isian') continue;
        if (used.has(it.id)) continue;
        if (pushItem({ ...it, topicId: sf.topicId })) {
          adaAmbil = true;
        }
        break;
      }
    }
    if (!adaAmbil) break;
    putar++;
  }

  // Fase B: isi tiap strata sampai kuotanya dengan PG fresh dulu (rondaan).
  for (let sIdx = 0; sIdx < nStrata && pushedItems.length < jumlah; sIdx++) {
    const s = strataFresh[sIdx];
    const quotaS = kuota[sIdx];
    let countS = 0;
    for (const p of pushedItems) {
      if (p.topicId === s.topicId) countS++;
    }
    for (
      let qq = 0;
      qq < s.items.length && countS < quotaS && pushedItems.length < jumlah;
      qq++
    ) {
      const itp = s.items[qq];
      if (itp.type !== 'multiple-choice') continue;
      if (used.has(itp.id)) continue;
      if (pushItem({ ...itp, topicId: s.topicId })) countS++;
    }
  }

  // Fase C: top-up dari pool benar (lama→baru), lintas strata.
  function topUpDariBenar(filterType: 'isian' | 'multiple-choice' | '') {
    let adaAmbil = true;
    while (
      pushedItems.length < jumlah &&
      adaAmbil &&
      !(filterType === 'isian' && totalIsianDiambil >= targetIsian)
    ) {
      adaAmbil = false;
      for (
        let s3 = 0;
        s3 < nStrata && pushedItems.length < jumlah;
        s3++
      ) {
        const sbArr = strataBenar[s3].items;
        for (let y = 0; y < sbArr.length; y++) {
          const itb = sbArr[y];
          if (used.has(itb.id)) continue;
          if (filterType && itb.type !== filterType) continue;
          pushItem({ ...itb, topicId: strataBenar[s3].topicId });
          adaAmbil = true;
          break;
        }
      }
    }
  }

  const butuhIsian = Math.max(0, targetIsian - totalIsianDiambil);
  if (butuhIsian > 0 && pushedItems.length < jumlah) topUpDariBenar('isian');
  if (pushedItems.length < jumlah) topUpDariBenar('multiple-choice');
  if (pushedItems.length < jumlah) topUpDariBenar('');

  const kurang = pushedItems.length < jumlah;

  const shuffledPicked = shuffleArray(pushedItems);

  const outQ: SoalPaketK4[] = [];
  for (const item of shuffledPicked) {
    const pub = proyeksikanSoalK4(item);
    if (pub.type === 'multiple-choice') {
      if (!pub.choices) continue;
      outQ.push({ ...pub, choices: pub.choices } as SoalPaketK4);
    } else {
      outQ.push(pub as SoalPaketK4);
    }
  }

  let jumlahIsian = 0;
  for (const q of outQ) {
    if (q.type === 'isian') jumlahIsian++;
  }

  return ok({
    subjectId,
    topicIds: topicIdsEcho,
    mode,
    jumlahDiminta: jumlah,
    jumlahDiberi: outQ.length,
    jumlahIsianDiminta: targetIsian,
    jumlahIsianDiberi: jumlahIsian,
    kurang,
    questions: outQ,
  });
}

export async function latihanKumpulK4(
  body: Record<string, unknown>
): Promise<ApiEnvelope> {
  const authResult = await requireAuth(body, ['murid']);
  if (!authResult.ok) return err(authResult.code, authResult.message);
  if (!(await bolehJenjang(authResult.ctx.session.username, 'K4'))) {
    return err('FORBIDDEN', PESAN_JENJANG_TERKUNCI);
  }
  const username = authResult.ctx.session.username;

  const subjectId = body.subjectId;
  if (typeof subjectId !== 'string' || !SUBJECT_IDS.includes(subjectId)) {
    return err('VALIDATION', 'subjectId tidak dikenal.');
  }

  const questionIds = body.questionIds;
  if (!Array.isArray(questionIds) || questionIds.length === 0) {
    return err('VALIDATION', 'questionIds wajib array berisi minimal satu soal.');
  }
  const seen: Record<string, boolean> = {};
  for (const qid of questionIds) {
    if (typeof qid !== 'string' || !qid) {
      return err('VALIDATION', 'questionIds harus berisi string id soal.');
    }
    if (seen[qid]) {
      return err('VALIDATION', 'questionIds tidak boleh berisi duplikat.');
    }
    seen[qid] = true;
  }

  const jawaban = body.jawaban;
  if (!jawaban || typeof jawaban !== 'object' || Array.isArray(jawaban)) {
    return err('VALIDATION', 'jawaban harus objek { questionId: nilai }.');
  }

  const durasiDetik = normalisasiDurasiDetik(body.durasiDetik);
  const waktuMap = normalisasiWaktu(body.waktu, durasiDetik);

  const byId = await bacaSoalByIds(questionIds as string[]);

  const topikDistinctKumpulK4 = new Set<string>();
  for (const qid of questionIds as string[]) {
    const row = byId.get(qid);
    if (row?.topic_id) topikDistinctKumpulK4.add(row.topic_id);
  }
  if (topikDistinctKumpulK4.size > 1) {
    const gate = await withTransaction(async (client) =>
      butuhPremium(client, username, 'K4', { fitur: 'custom' }),
    );
    if (!gate.boleh) {
      return err(
        'PREMIUM_REQUIRED',
        'Fitur ini berbayar untuk Kelas 4. Masa trial 7 hari kamu sudah habis \u2014 minta wali untuk berlangganan.',
      );
    }
  }

  const hasil: HasilKumpulK4[] = [];
  const perTopikUrut: string[] = [];
  const perTopikAgg: Record<string, PerTopikAgg> = {};
  const perJenis: PerJenis = {
    pg: { benar: 0, total: 0 },
    isian: { benar: 0, total: 0 },
  };
  let benarTotal = 0;
  let totalSoal = 0;
  let dijawabTotal = 0;

  for (const id of questionIds as string[]) {
    const row = byId.get(id);
    if (!row) {
      return err('VALIDATION', `Soal "${id}" tidak ditemukan di bank.`);
    }
    if (row.learner_availability !== 'available') {
      return err('VALIDATION', `Soal "${id}" tidak tersedia untuk latihan.`);
    }
    if (row.review_status === 'rejected') {
      return err('VALIDATION', `Soal "${id}" tidak tersedia untuk latihan.`);
    }
    if (row.subject_id !== subjectId) {
      return err(
        'VALIDATION',
        `Soal "${id}" bukan bagian dari subjectId "${subjectId}".`
      );
    }

    const rowType = row.type || 'multiple-choice';
    let jenisKey: 'pg' | 'isian';
    if (rowType === 'isian') jenisKey = 'isian';
    else if (rowType === 'multiple-choice') jenisKey = 'pg';
    else {
      return err('VALIDATION', `type soal "${id}" tidak dikenal.`);
    }

    const topicId = row.topic_id || '';
    const nilai = (jawaban as Record<string, unknown>)[id];
    let dijawab = false;
    let benar = false;
    let jawabanmu: string | null = null;
    let kunci: string;

    if (rowType === 'multiple-choice') {
      const pilihan = parseChoices(row.choices);
      if (!pilihan) {
        return err('INTERNAL', `Data pilihan soal "${id}" rusak. Hubungi admin.`);
      }
      const answerIdx = Number(row.answer_index);
      if (
        !(answerIdx >= 0 && answerIdx <= 3 && Math.floor(answerIdx) === answerIdx)
      ) {
        return err('INTERNAL', `Data kunci soal "${id}" rusak. Hubungi admin.`);
      }
      kunci = ['A', 'B', 'C', 'D'][answerIdx];
      if (nilai !== undefined && nilai !== null) {
        if (
          typeof nilai !== 'number' ||
          !Number.isInteger(nilai) ||
          nilai < 0 ||
          nilai > 3
        ) {
          return err('VALIDATION', `Jawaban soal "${id}" harus angka 0–3.`);
        }
        dijawab = true;
        jawabanmu = ['A', 'B', 'C', 'D'][nilai];
        benar = nilai === answerIdx;
      }
    } else {
      // isian
      kunci = row.answer_text ?? '';
      if (nilai !== undefined && nilai !== null) {
        if (typeof nilai !== 'string') {
          return err('VALIDATION', `Jawaban soal "${id}" harus berupa teks.`);
        }
        if (nilai.trim()) {
          if (nilai.length > 200) {
            return err('VALIDATION', `Jawaban soal "${id}" maksimal 200 karakter.`);
          }
          dijawab = true;
          jawabanmu = nilai;
          const alternatifRaw =
            row.alternatives === null || row.alternatives === undefined
              ? ''
              : JSON.stringify(row.alternatives);
          const alternatif = parseAlternatives(alternatifRaw);
          benar = isianJawabanBenar(nilai, kunci, alternatif);
        }
      }
    }

    totalSoal += 1;
    if (dijawab) dijawabTotal += 1;
    if (benar) benarTotal += 1;
    perJenis[jenisKey].total += 1;
    if (benar) perJenis[jenisKey].benar += 1;

    const detik = ambilDetik(waktuMap, id);

    if (!perTopikAgg[topicId]) {
      perTopikAgg[topicId] = {
        topicId,
        benar: 0,
        total: 0,
        waktuTotal: 0,
        jumlahWaktu: 0,
      };
      perTopikUrut.push(topicId);
    }
    perTopikAgg[topicId].total += 1;
    if (benar) perTopikAgg[topicId].benar += 1;
    if (dijawab && detik !== null) {
      perTopikAgg[topicId].waktuTotal += detik;
      perTopikAgg[topicId].jumlahWaktu += 1;
    }

    hasil.push({
      id,
      topicId,
      benar,
      kunci,
      pembahasan: row.explanation ?? '',
      jawabanmu,
      detik,
    });
  }

  const skor = Math.round((benarTotal / totalSoal) * 1000) / 10;

  const perTopik: PerTopikKumpulK4[] = perTopikUrut.map((tid) => {
    const ag = perTopikAgg[tid];
    return {
      topicId: ag.topicId,
      title: judulTopik(subjectId, ag.topicId),
      benar: ag.benar,
      total: ag.total,
      rataDetikPerSoal:
        ag.jumlahWaktu > 0 ? ag.waktuTotal / ag.jumlahWaktu : null,
    };
  });

  const rataDetikPerSoal =
    durasiDetik !== null && dijawabTotal > 0 ? durasiDetik / dijawabTotal : null;

  const out: Record<string, unknown> = {
    skor,
    benar: benarTotal,
    total: totalSoal,
    durasiDetik,
    rataDetikPerSoal,
    perTopik,
    perJenis,
    hasil,
  };
  if (body.mode !== undefined) out.mode = body.mode;
  if (body.topicIds !== undefined) out.topicIds = body.topicIds;
  return ok(out);
}

export async function latihanKumpul(
  body: Record<string, unknown>
): Promise<ApiEnvelope> {
  const authResult = await requireAuth(body, ['murid']);
  if (!authResult.ok) return err(authResult.code, authResult.message);
  if (!(await bolehJenjang(authResult.ctx.session.username, 'K4'))) {
    return err('FORBIDDEN', PESAN_JENJANG_TERKUNCI);
  }
  const username = authResult.ctx.session.username;

  const questionIds = body.questionIds;
  if (!Array.isArray(questionIds) || questionIds.length === 0) {
    return err('VALIDATION', 'questionIds wajib array berisi minimal satu soal.');
  }
  const seen: Record<string, boolean> = {};
  for (const qid of questionIds) {
    if (typeof qid !== 'string' || !qid) {
      return err('VALIDATION', 'questionIds harus berisi string id soal.');
    }
    if (seen[qid]) {
      return err('VALIDATION', 'questionIds tidak boleh berisi duplikat.');
    }
    seen[qid] = true;
  }

  const jawaban = body.jawaban;
  if (!jawaban || typeof jawaban !== 'object' || Array.isArray(jawaban)) {
    return err('VALIDATION', 'jawaban harus objek { questionId: nilai }.');
  }

  const durasiDetik = normalisasiDurasiDetik(body.durasiDetik);
  const waktuMap = normalisasiWaktu(body.waktu, durasiDetik);

  const byId = await bacaSoalByIds(questionIds as string[]);

  const topikSet = new Set<string>();
  for (const qid of questionIds as string[]) {
    const row = byId.get(qid);
    const topik = row?.topic_id;
    if (typeof topik === 'string' && topik) topikSet.add(topik);
  }
  if (perluPremiumLatihan('', topikSet.size)) {
    const gate = await withTransaction(async (client) =>
      butuhPremium(client, username, 'K4', { fitur: 'custom' }),
    );
    if (!gate.boleh) {
      return err(
        'PREMIUM_REQUIRED',
        'Fitur ini berbayar untuk Kelas 4. Masa trial 7 hari kamu sudah habis \u2014 minta wali untuk berlangganan.',
      );
    }
  }

  const hasil: HasilKumpulK4[] = [];
  const perTopikUrut: string[] = [];
  const perTopikAgg: Record<string, PerTopikAgg> = {};
  const perJenis: PerJenis = {
    pg: { benar: 0, total: 0 },
    isian: { benar: 0, total: 0 },
  };
  let benarTotal = 0;
  let totalSoal = 0;
  let dijawabTotal = 0;

  for (const id of questionIds as string[]) {
    const row = byId.get(id);
    if (!row) {
      return err('VALIDATION', `Soal "${id}" tidak ditemukan di bank.`);
    }
    if (row.learner_availability !== 'available') {
      return err('VALIDATION', `Soal "${id}" tidak tersedia untuk latihan.`);
    }
    if (row.review_status === 'rejected') {
      return err('VALIDATION', `Soal "${id}" tidak tersedia untuk latihan.`);
    }

    const rowType = row.type || 'multiple-choice';
    let jenisKey: 'pg' | 'isian';
    if (rowType === 'isian') jenisKey = 'isian';
    else if (rowType === 'multiple-choice') jenisKey = 'pg';
    else {
      return err('VALIDATION', `type soal "${id}" tidak dikenal.`);
    }

    const topicId = row.topic_id || '';
    const subjectIdSoal = row.subject_id || '';
    const nilai = (jawaban as Record<string, unknown>)[id];
    let dijawab = false;
    let benar = false;
    let jawabanmu: string | null = null;
    let kunci: string;

    if (rowType === 'multiple-choice') {
      const pilihan = parseChoices(row.choices);
      if (!pilihan) {
        return err('INTERNAL', `Data pilihan soal "${id}" rusak. Hubungi admin.`);
      }
      const answerIdx = Number(row.answer_index);
      if (
        !(answerIdx >= 0 && answerIdx <= 3 && Math.floor(answerIdx) === answerIdx)
      ) {
        return err('INTERNAL', `Data kunci soal "${id}" rusak. Hubungi admin.`);
      }
      kunci = ['A', 'B', 'C', 'D'][answerIdx];
      if (nilai !== undefined && nilai !== null) {
        if (
          typeof nilai !== 'number' ||
          !Number.isInteger(nilai) ||
          nilai < 0 ||
          nilai > 3
        ) {
          return err('VALIDATION', `Jawaban soal "${id}" harus angka 0–3.`);
        }
        dijawab = true;
        jawabanmu = ['A', 'B', 'C', 'D'][nilai];
        benar = nilai === answerIdx;
      }
    } else {
      kunci = row.answer_text ?? '';
      if (nilai !== undefined && nilai !== null) {
        if (typeof nilai !== 'string') {
          return err('VALIDATION', `Jawaban soal "${id}" harus berupa teks.`);
        }
        if (nilai.trim()) {
          if (nilai.length > 200) {
            return err('VALIDATION', `Jawaban soal "${id}" maksimal 200 karakter.`);
          }
          dijawab = true;
          jawabanmu = nilai;
          const alternatifRaw =
            row.alternatives === null || row.alternatives === undefined
              ? ''
              : JSON.stringify(row.alternatives);
          const alternatif = parseAlternatives(alternatifRaw);
          benar = isianJawabanBenar(nilai, kunci, alternatif);
        }
      }
    }

    totalSoal += 1;
    if (dijawab) dijawabTotal += 1;
    if (benar) benarTotal += 1;
    perJenis[jenisKey].total += 1;
    if (benar) perJenis[jenisKey].benar += 1;

    const detik = ambilDetik(waktuMap, id);

    if (!perTopikAgg[topicId]) {
      perTopikAgg[topicId] = {
        topicId,
        subjectId: subjectIdSoal,
        benar: 0,
        total: 0,
        waktuTotal: 0,
        jumlahWaktu: 0,
      };
      perTopikUrut.push(topicId);
    }
    perTopikAgg[topicId].total += 1;
    if (benar) perTopikAgg[topicId].benar += 1;
    if (dijawab && detik !== null) {
      perTopikAgg[topicId].waktuTotal += detik;
      perTopikAgg[topicId].jumlahWaktu += 1;
    }

    hasil.push({
      id,
      topicId,
      benar,
      kunci,
      pembahasan: row.explanation ?? '',
      jawabanmu,
      detik,
    });
  }

  const skor = Math.round((benarTotal / totalSoal) * 1000) / 10;

  const perTopik: PerTopikKumpulK4[] = perTopikUrut.map((tid) => {
    const ag = perTopikAgg[tid];
    return {
      topicId: ag.topicId,
      title: judulTopik(ag.subjectId ?? '', ag.topicId),
      benar: ag.benar,
      total: ag.total,
      rataDetikPerSoal:
        ag.jumlahWaktu > 0 ? ag.waktuTotal / ag.jumlahWaktu : null,
    };
  });

  const rataDetikPerSoal =
    durasiDetik !== null && dijawabTotal > 0 ? durasiDetik / dijawabTotal : null;

  return ok({
    skor,
    benar: benarTotal,
    total: totalSoal,
    durasiDetik,
    rataDetikPerSoal,
    perTopik,
    perJenis,
    hasil,
  });
}

// ========== Map handler K4 ==========

export type LatihanAction =
  | 'latihan.getTopikK4'
  | 'latihan.getPaketK4'
  | 'latihan.kumpulK4'
  | 'latihan.kumpul';

export const latihanHandlers: Record<
  LatihanAction,
  (body: Record<string, unknown>) => Promise<ApiEnvelope>
> = {
  'latihan.getTopikK4': latihanGetTopikK4,
  'latihan.getPaketK4': latihanGetPaketK4,
  'latihan.kumpulK4': latihanKumpulK4,
  'latihan.kumpul': latihanKumpul,
};
