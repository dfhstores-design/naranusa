import { randomBytes } from 'node:crypto';
import { ok, err } from '../errors.ts';
import type { ApiEnvelope } from '../errors.ts';
import { query, withTransaction } from '../db.ts';
import { requireAuth } from '../auth.ts';
import { bolehJenjang, butuhPremium, fiturBerbayarLatihan, PESAN_JENJANG_TERKUNCI } from '../premium.ts';
import type { PoolClient } from 'pg';
import {
  isianJawabanBenar,
  parseAlternatives,
  shuffleArray,
  normalisasiDurasiDetik,
  normalisasiWaktu,
  ambilDetik,
} from './latihan.ts';

type Body = Record<string, unknown>;

interface BankRowK6 {
  id: string;
  mapel: string;
  mode: string;
  status: string;
  bab: string;
  subbab: string;
  sumber: string;
  tipe_soal: string;
  stimulus_id: string;
  pertanyaan: string;
  indikator_tka: string;
  level: string;
  kunci: string;
  pembahasan: string;
  alternatif: string;
  opsi_a: string;
  opsi_b: string;
  opsi_c: string;
  opsi_d: string;
  paket: string;
}

interface DaftarIsiRowK6 {
  mapel: string;
  bab: string;
  subbab: string;
  urutan: string | number;
}

interface ModeRowK6 {
  mapel: string;
  mode: string;
  sumber_id: string;
  bab_daftar: unknown;
}

interface StimulusRowK6 {
  stimulus_id: string;
  jenis: string;
  isi: string;
}

interface RiwayatRowK6 {
  question_id: string;
  topic_id: string;
  benar: boolean;
  dijawab_pada: Date | string;
  id: string;
}

interface AttemptRow {
  attempt_id: string;
  username: string;
  mapel: string;
  jenis: string;
  paket_json: unknown;
  jawaban_json: unknown;
  skor: string | number | null;
  skor_per_indikator_json: unknown;
  mulai_pada: Date | string;
  selesai_pada: Date | string | null;
  terlambat: boolean;
}

export interface BarisBankK6 {
  id: string;
  mapel: string;
  mode: string;
  status: string;
  bab: string;
  subbab: string;
  sumberId: string;
  tipe: string;
  stimulus_id: string;
  pertanyaan: string;
  indikator_tka: string;
  level: string;
  kunci: string;
  pembahasan: string;
  alternatif: string;
  opsi_a: string;
  opsi_b: string;
  opsi_c: string;
  opsi_d: string;
  paket: string;
}

interface BankOnceK6 {
  rows: BarisBankK6[];
  perStrata: Record<string, BarisBankK6[]>;
  perBab: Record<string, number>;
  perBabSumber: Record<string, string>;
}

interface DaftarIsiK6 {
  urutanBab: string[];
  subbabPerBab: Record<string, string[]>;
  babSet: Set<string>;
}

interface ModeK6 {
  sumberId: string;
  mode: string;
  bab: string[];
}

export interface StimulusK6 {
  id: string;
  jenis: string;
  isi: string;
}

export interface SoalK6Internal {
  id: string;
  stimulus_id: string;
  tipe_soal: string;
  pertanyaan: string;
  indikator_tka: string;
  level: string;
  opsi: string[];
  opsiAsli: string[];
  opsiAsliIdx: number[];
  kunciRaw: string;
  alternatif: string[];
  pembahasan: string;
  bab?: string;
  subbab?: string;
}

export interface PaketSusun {
  questions: SoalK6Internal[];
  stimuli: StimulusK6[];
}

interface PaketServer {
  mapel: string;
  jenis: string;
  durasiMenit: number;
  mulaiPada: string;
  totalSoal: number;
  questions: SoalK6Internal[];
  stimuli: StimulusK6[];
  mode?: string;
  bab?: string[];
}

export interface PubQuestion {
  id: string;
  stimulus_id: string;
  tipe_soal: string;
  pertanyaan: string;
  opsi: string[];
  indikator_tka: string;
  level: string;
  bab?: string;
  subbab?: string;
}

export interface PubAttempt {
  attemptId: string;
  mapel: string;
  jenis: string;
  durasiMenit: number;
  totalSoal: number;
  stimuli: StimulusK6[];
  questions: PubQuestion[];
  mode?: string;
  bab?: string[];
  jumlahDiminta?: number;
  jumlahDiberi?: number;
  kurang?: boolean;
  isianCapBestEffort?: boolean;
}

export interface AttemptDb {
  attempt_id: string;
  username: string;
  mapel: string;
  jenis: string;
  paket_json: unknown;
  jawaban_json: unknown;
  skor: number | null;
  skor_per_indikator_json: unknown;
  mulai_pada: string;
  selesai_pada: string | null;
  terlambat: boolean;
}

export interface SusunPaketOpts {
  jumlahTarget: number;
  kelompokkanPerStimulus: boolean;
  maxIsian: number;
}

interface CapIsianResult {
  rows: BarisBankK6[];
  bestEffort: boolean;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function toStringTrim(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function isBusyError(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code;
  return code === "55P03";
}

function latihanJudulBuku_(sumberId: string): string {
  if (sumberId === 'gakko-vol1') return 'Belajar Bersama Temanmu Matematika Vol 1';
  if (sumberId === 'gakko-vol2') return 'Belajar Bersama Temanmu Matematika Vol 2';
  if (sumberId === 'dicky') return 'Matematika SD/MI Kelas VI (Dicky Susanto dkk., 2022)';
  if (sumberId === 'bi-rev2025') return 'Bahasa Indonesia: Anak-Anak yang Mengubah Dunia (Edisi Revisi 2025)';
  if (sumberId === 'ipas-rev2025') return 'Ilmu Pengetahuan Alam dan Sosial untuk SD/MI Kelas VI (Edisi Revisi 2025)';
  if (sumberId === 'pp-2023') return 'Pendidikan Pancasila untuk SD/MI Kelas VI (2023)';
  if (sumberId === 'inggris-nusantara-2024') return 'English for Nusantara Kids untuk SD/MI Kelas VI (2024)';
  if (sumberId === 'pai-2022') return 'Pendidikan Agama Islam dan Budi Pekerti untuk SD/MI Kelas VI (2022)';
  if (sumberId === 'pjok-rev2025') return 'Pendidikan Jasmani, Olahraga, dan Kesehatan untuk SD/MI Kelas VI (Edisi Revisi 2025)';
  return sumberId;
}

function latihanLabelMode_(modeId: string): string {
  const m = modeId || '';
  if (m === 'uts-ganjil') return 'UTS Ganjil';
  if (m === 'uas-ganjil') return 'UAS Ganjil';
  if (m === 'uts-genap') return 'UTS Genap';
  if (m === 'uas-genap') return 'UAS Genap';
  return m;
}

async function latihanBacaBankSekali_(mapel: string): Promise<BankOnceK6> {
  const out: BankOnceK6 = { rows: [], perStrata: {}, perBab: {}, perBabSumber: {} };
  const sql = `SELECT id, mapel, mode, status, bab, subbab, sumber, tipe_soal, stimulus_id,
                pertanyaan, indikator_tka, level, kunci, pembahasan, alternatif,
                opsi_a, opsi_b, opsi_c, opsi_d, paket
                FROM bank_soal_kelas6
                WHERE mode = 'latihan' AND lower(mapel) = lower($1) AND lower(status) = 'lolos'`;
  const res = await query<BankRowK6>(sql, [mapel]);
  const rows = res.rows;

  for (const row of rows) {
    const sumber = typeof row.sumber === 'string' ? row.sumber : '';
    let sumberId = '';
    if (mapel === 'ipas') sumberId = 'ipas-rev2025';
    else if (mapel === 'pp') sumberId = 'pp-2023';
    else if (mapel === 'inggris') sumberId = 'inggris-nusantara-2024';
    else if (mapel === 'pai') sumberId = 'pai-2022';
    else if (mapel === 'pjok') sumberId = 'pjok-rev2025';
    else if (sumber.includes('Volume 1')) sumberId = 'gakko-vol1';
    else if (sumber.includes('Volume 2')) sumberId = 'gakko-vol2';
    else if (sumber.includes('Dicky Susanto')) sumberId = 'dicky';
    else if (sumber.includes('Edisi Revisi')) sumberId = 'bi-rev2025';
    if (!sumberId) continue;

    const bab = typeof row.bab === 'string' ? row.bab.trim() : '';
    if (!bab) continue;
    const subbab = typeof row.subbab === 'string' ? row.subbab.trim() : '';
    if (!subbab) continue;
    const tipe = typeof row.tipe_soal === 'string' ? row.tipe_soal.toLowerCase() : '';

    const baris: BarisBankK6 = {
      id: typeof row.id === 'string' ? row.id : '',
      mapel: typeof row.mapel === 'string' ? row.mapel : '',
      mode: typeof row.mode === 'string' ? row.mode : '',
      status: typeof row.status === 'string' ? row.status : '',
      bab,
      subbab,
      sumberId,
      tipe,
      stimulus_id: typeof row.stimulus_id === 'string' ? row.stimulus_id : '',
      pertanyaan: typeof row.pertanyaan === 'string' ? row.pertanyaan : '',
      indikator_tka: typeof row.indikator_tka === 'string' ? row.indikator_tka : '',
      level: typeof row.level === 'string' ? row.level : '',
      kunci: typeof row.kunci === 'string' ? row.kunci : '',
      pembahasan: typeof row.pembahasan === 'string' ? row.pembahasan : '',
      alternatif: typeof row.alternatif === 'string' ? row.alternatif : '',
      opsi_a: typeof row.opsi_a === 'string' ? row.opsi_a : '',
      opsi_b: typeof row.opsi_b === 'string' ? row.opsi_b : '',
      opsi_c: typeof row.opsi_c === 'string' ? row.opsi_c : '',
      opsi_d: typeof row.opsi_d === 'string' ? row.opsi_d : '',
      paket: typeof row.paket === 'string' ? row.paket : '',
    };

    if (!baris.id) continue;

    out.rows.push(baris);
    const kunci = bab + '|' + subbab;
    if (!out.perStrata[kunci]) out.perStrata[kunci] = [];
    out.perStrata[kunci].push(baris);
    out.perBab[bab] = (out.perBab[bab] || 0) + 1;
    if (!out.perBabSumber[bab]) out.perBabSumber[bab] = sumberId;
  }

  return out;
}

async function latihanBacaDaftarIsi_(mapel: string): Promise<DaftarIsiK6> {
  const out: DaftarIsiK6 = { urutanBab: [], subbabPerBab: {}, babSet: new Set() };
  const sql = `SELECT mapel, bab, subbab, urutan
               FROM daftar_isi_kelas6
               WHERE lower(mapel) = lower($1)
               ORDER BY urutan ASC`;
  const res = await query<DaftarIsiRowK6>(sql, [mapel]);
  const rows = res.rows;

  for (const row of rows) {
    const bab = toStringTrim(row.bab);
    if (!bab) continue;
    const subbab = toStringTrim(row.subbab);
    if (!out.babSet.has(bab)) {
      out.babSet.add(bab);
      out.urutanBab.push(bab);
      out.subbabPerBab[bab] = [];
    }
    if (subbab && !out.subbabPerBab[bab].includes(subbab)) {
      out.subbabPerBab[bab].push(subbab);
    }
  }

  return out;
}

async function latihanBacaMode_(mapel: string): Promise<ModeK6[]> {
  const sql = `SELECT mapel, mode, sumber_id, bab_daftar
               FROM latihan_mode_kelas6
               WHERE lower(mapel) = lower($1)`;
  const res = await query<ModeRowK6>(sql, [mapel]);
  const rows = res.rows;
  const out: ModeK6[] = [];

  for (const row of rows) {
    const sumberId = toStringTrim(row.sumber_id);
    const modeId = toStringTrim(row.mode);
    if (!modeId) continue;

    const babDaftarRaw = row.bab_daftar;
    const babList: string[] = [];
    if (Array.isArray(babDaftarRaw)) {
      for (const part of babDaftarRaw) {
        if (typeof part === 'string') {
          const judul = part.trim();
          if (judul) babList.push(judul);
        }
      }
    }

    out.push({ sumberId, mode: modeId, bab: babList });
  }

  return out;
}

export async function tkaReadStimulus_(): Promise<Record<string, StimulusK6>> {
  const sql = `SELECT stimulus_id, jenis, isi FROM stimulus_kelas6`;
  const res = await query<StimulusRowK6>(sql);
  const rows = res.rows;
  const out: Record<string, StimulusK6> = {};

  for (const row of rows) {
    const id = toStringTrim(row.stimulus_id);
    if (!id) continue;
    out[id] = {
      id,
      jenis: typeof row.jenis === 'string' ? row.jenis : '',
      isi: typeof row.isi === 'string' ? row.isi : '',
    };
  }

  return out;
}

async function riwayatSudahBenar6_(username: string, babSet: Set<string>): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!username || !babSet.size) return out;

  const babArray = Array.from(babSet);
  const sql = `SELECT question_id, topic_id, benar, dijawab_pada, id
               FROM riwayat_jawaban
               WHERE username = $1 AND topic_id = ANY($2::text[])
               ORDER BY dijawab_pada ASC, id ASC`;
  const res = await query<RiwayatRowK6>(sql, [username, babArray]);
  const rows = res.rows;

  const terakhir: Record<string, { benar: boolean; waktu: string }> = {};
  for (const row of rows) {
    const qid = typeof row.question_id === 'string' ? row.question_id : '';
    if (!qid) continue;
    const topic = toStringTrim(row.topic_id);
    if (!babSet.has(topic)) continue;
    const benar = row.benar === true || Number(row.benar) === 1;
    const dij = row.dijawab_pada;
    const waktu = dij instanceof Date
      ? dij.toISOString()
      : (typeof dij === 'string' ? dij : String(dij || ''));
    terakhir[qid] = { benar, waktu };
  }

  for (const qid of Object.keys(terakhir)) {
    if (terakhir[qid].benar) out[qid] = terakhir[qid].waktu;
  }

  return out;
}

function latihanBagiKuotaStrata_(stratKeys: string[], strataPool: Record<string, number>, target: number): Record<string, number> {
  const kuota: Record<string, number> = {};
  let totalPool = 0;
  for (const k of stratKeys) totalPool += strataPool[k] || 0;
  if (totalPool === 0 || target <= 0) return kuota;

  const rawArr: Array<{ key: string; raw: number; frac: number; pool: number }> = [];
  let sumBase = 0;
  for (const k of stratKeys) {
    const pool = strataPool[k] || 0;
    const raw = target * pool / totalPool;
    const base = Math.floor(raw);
    kuota[k] = base;
    sumBase += base;
    rawArr.push({ key: k, raw, frac: raw - base, pool });
  }

  let sisa = target - sumBase;
  rawArr.sort((a, b) => {
    if (b.frac !== a.frac) return b.frac - a.frac;
    if (b.pool !== a.pool) return b.pool - a.pool;
    return stratKeys.indexOf(a.key) - stratKeys.indexOf(b.key);
  });

  for (let i = 0; i < rawArr.length && sisa > 0; i++) {
    kuota[rawArr[i].key] += 1;
    sisa -= 1;
  }

  for (const key of stratKeys) {
    while (kuota[key] > (strataPool[key] || 0)) {
      kuota[key] -= 1;
      let dialihkan = false;
      const order = shuffleArray([...stratKeys]);
      for (const other of order) {
        if (other === key) continue;
        if (kuota[other] < (strataPool[other] || 0)) {
          kuota[other] += 1;
          dialihkan = true;
          break;
        }
      }
      if (!dialihkan) break;
    }
  }

  return kuota;
}

function latihanAmbilDariStrata_(baris: BarisBankK6[], kuota: number, kelompokkanStimulus: boolean): BarisBankK6[] {
  if (kuota <= 0) return [];

  if (!kelompokkanStimulus) {
    const acak = shuffleArray([...baris]);
    return acak.slice(0, kuota);
  }

  const daftarGrup: BarisBankK6[][] = [];
  const grup = new Map<string, BarisBankK6[]>();
  const grupUrut: string[] = [];

  for (const b of baris) {
    const tipe = b.tipe;
    const sid = b.stimulus_id;
    if (tipe === 'isian' || !sid) {
      daftarGrup.push([b]);
      continue;
    }
    if (!grup.has(sid)) {
      grup.set(sid, []);
      grupUrut.push(sid);
    }
    grup.get(sid)!.push(b);
  }

  for (const sid of grupUrut) {
    daftarGrup.push(grup.get(sid)!);
  }

  const grupAcak = shuffleArray(daftarGrup);
  const hasil: BarisBankK6[] = [];
  for (const grp of grupAcak) {
    for (const b of grp) {
      if (hasil.length >= kuota) break;
      hasil.push(b);
    }
    if (hasil.length >= kuota) break;
  }

  return hasil;
}

function latihanSampling_(poolRows: BarisBankK6[], jumlah: number, kelompokkanStimulus: boolean): BarisBankK6[] {
  if (poolRows.length <= jumlah) return [...poolRows];

  const stratKeys: string[] = [];
  const strata: Record<string, BarisBankK6[]> = {};
  for (const b of poolRows) {
    const key = b.bab + '|' + b.subbab;
    if (!strata[key]) {
      strata[key] = [];
      stratKeys.push(key);
    }
    strata[key].push(b);
  }

  const strataPool: Record<string, number> = {};
  for (const key of stratKeys) strataPool[key] = strata[key].length;

  const kuota = latihanBagiKuotaStrata_(stratKeys, strataPool, jumlah);
  const hasil: BarisBankK6[] = [];
  for (const key of stratKeys) {
    const amb = latihanAmbilDariStrata_(strata[key], kuota[key] || 0, kelompokkanStimulus);
    hasil.push(...amb);
  }

  return hasil;
}

function latihanTegakkanCapIsian_(terpilih: BarisBankK6[], poolRows: BarisBankK6[], maxIsian: number, babTerpilih: string[]): CapIsianResult {
  let countIsian = 0;
  for (const b of terpilih) if (b.tipe === 'isian') countIsian++;
  if (countIsian <= maxIsian) return { rows: [...terpilih], bestEffort: false };

  const sudah = new Set<string>();
  for (const b of terpilih) sudah.add(b.id);

  const _key = (b: BarisBankK6) => b.bab + '|' + b.subbab;
  const isianPerStrata: Record<string, BarisBankK6[]> = {};
  for (const b of terpilih) {
    if (b.tipe !== 'isian') continue;
    const kk = _key(b);
    if (!isianPerStrata[kk]) isianPerStrata[kk] = [];
    isianPerStrata[kk].push(b);
  }

  const strataUrut = Object.keys(isianPerStrata);
  strataUrut.sort((a, b) => isianPerStrata[b].length - isianPerStrata[a].length);

  const nonIsianPool = poolRows.filter(b => b.tipe !== 'isian');
  let kelebihan = countIsian - maxIsian;

  const _cariPengganti = (preferBab: string[], preferStrata: string): BarisBankK6 | null => {
    const acakNon = shuffleArray([...nonIsianPool]);
    for (const b of acakNon) {
      if (sudah.has(b.id)) continue;
      if (_key(b) === preferStrata) return b;
    }
    for (const b of acakNon) {
      if (sudah.has(b.id)) continue;
      if (preferBab.includes(b.bab)) return b;
    }
    for (const b of acakNon) {
      if (sudah.has(b.id)) continue;
      return b;
    }
    return null;
  };

  const hasil = [...terpilih];
  let bestEffort = false;

  for (const ks of strataUrut) {
    if (kelebihan <= 0) break;
    const isianStrata = isianPerStrata[ks];
    for (let q = isianStrata.length - 1; q >= 0 && kelebihan > 0; q--) {
      const isianBaris = isianStrata[q];
      const idIsian = isianBaris.id;
      const pengganti = _cariPengganti(babTerpilih, ks);
      const idx = hasil.findIndex(b => b.id === idIsian);
      if (idx === -1) continue;

      if (pengganti) {
        sudah.add(pengganti.id);
        sudah.delete(idIsian);
        hasil[idx] = pengganti;
        kelebihan--;
      } else {
        bestEffort = true;
        kelebihan--;
      }
    }
  }

  return { rows: hasil, bestEffort };
}

function latihanRegroupBI_(paket: PaketSusun): void {
  const questions = paket.questions;
  const ditempatkan = new Set<string>();
  const hasil: SoalK6Internal[] = [];

  for (const q of questions) {
    const sid = q.stimulus_id;
    if (!sid) {
      hasil.push(q);
      continue;
    }
    if (ditempatkan.has(sid)) continue;
    ditempatkan.add(sid);
    for (const qq of questions) {
      if (qq.stimulus_id === sid) hasil.push(qq);
    }
  }

  paket.questions = hasil;

  const stimuliMap: Record<string, StimulusK6> = {};
  for (const s of paket.stimuli) stimuliMap[s.id] = s;
  const newStim: StimulusK6[] = [];
  const sudahStim = new Set<string>();

  for (const q of paket.questions) {
    const sid2 = q.stimulus_id;
    if (!sid2 || sudahStim.has(sid2)) continue;
    sudahStim.add(sid2);
    if (stimuliMap[sid2]) newStim.push(stimuliMap[sid2]);
  }

  paket.stimuli = newStim;
}

export function tkaParseKunciHuruf_(kunci: unknown): string[] {
  const s = typeof kunci === 'string' ? kunci.trim() : '';
  if (!s) return [];
  return s.split(',').map(p => p.trim().toUpperCase()).filter(Boolean);
}

export function tkaParseKunciKategori_(kunci: unknown): string[] {
  const s = typeof kunci === 'string' ? kunci.trim() : '';
  if (!s) return [];
  return s.split(',').map(p => p.trim()).filter(Boolean);
}

export function tkaSusunPaket_(bankRows: BarisBankK6[], stimuli: Record<string, StimulusK6>, opts: SusunPaketOpts): PaketSusun {
  const { jumlahTarget, kelompokkanPerStimulus, maxIsian } = opts;
  let pilih: BarisBankK6[];

  if (bankRows.length > jumlahTarget) {
    const poolIsian: BarisBankK6[] = [];
    const poolNon: BarisBankK6[] = [];
    for (const b of bankRows) {
      if (b.tipe === 'isian') poolIsian.push(b);
      else poolNon.push(b);
    }

    const terpilih: BarisBankK6[] = [];

    if (kelompokkanPerStimulus) {
      const grupNon = new Map<string, BarisBankK6[]>();
      const nonGrupNon: BarisBankK6[] = [];
      for (const b of poolNon) {
        const sid = b.stimulus_id;
        if (sid) {
          if (!grupNon.has(sid)) grupNon.set(sid, []);
          grupNon.get(sid)!.push(b);
        } else {
          nonGrupNon.push(b);
        }
      }

      for (const sid of grupNon.keys()) {
        terpilih.push(...grupNon.get(sid)!);
      }

      const nonGrupNonAcak = shuffleArray(nonGrupNon);
      const poolIsianAcak = shuffleArray(poolIsian);
      const nIs = Math.min(maxIsian, poolIsianAcak.length);
      for (let i = 0; i < nIs; i++) terpilih.push(poolIsianAcak[i]);
      while (terpilih.length < jumlahTarget && nonGrupNonAcak.length > 0) {
        terpilih.push(nonGrupNonAcak.shift()!);
      }
      pilih = terpilih.slice(0, jumlahTarget);
    } else {
      const poolIsianAcak = shuffleArray(poolIsian);
      const poolNonAcak = shuffleArray(poolNon);
      const nIsianPilih = Math.min(maxIsian, poolIsianAcak.length);
      let nNonPilih = jumlahTarget - nIsianPilih;
      if (nNonPilih > poolNonAcak.length) nNonPilih = poolNonAcak.length;

      for (let i = 0; i < nIsianPilih; i++) terpilih.push(poolIsianAcak[i]);
      for (let i = 0; i < nNonPilih; i++) terpilih.push(poolNonAcak[i]);

      if (terpilih.length < jumlahTarget) {
        for (let i = nIsianPilih; i < poolIsianAcak.length && terpilih.length < jumlahTarget && i < maxIsian; i++) {
          terpilih.push(poolIsianAcak[i]);
        }
      }

      pilih = shuffleArray(terpilih);
    }
  } else {
    pilih = shuffleArray([...bankRows]);
  }

  const soalOut: SoalK6Internal[] = [];

  for (const baris of pilih) {
    const id = baris.id;
    const stimulusId = baris.stimulus_id;
    const tipe = baris.tipe;
    const pertanyaan = baris.pertanyaan;
    const indikator = baris.indikator_tka;
    const level = baris.level;
    const kunciRaw = baris.kunci;
    const pembahasan = baris.pembahasan;
    const alternatif = parseAlternatives(baris.alternatif);

    if (tipe === 'isian') {
      soalOut.push({
        id,
        stimulus_id: '',
        tipe_soal: tipe,
        pertanyaan,
        indikator_tka: indikator,
        level,
        opsi: [],
        opsiAsli: [],
        opsiAsliIdx: [],
        kunciRaw,
        alternatif,
        pembahasan,
      });
      continue;
    }

    let opsiAsli: string[];
    if (tipe === 'kategori') {
      opsiAsli = [baris.opsi_a, baris.opsi_b, baris.opsi_c];
    } else {
      opsiAsli = [baris.opsi_a, baris.opsi_b, baris.opsi_c, baris.opsi_d];
    }

    let permutasi: number[];
    if (tipe === 'kategori') {
      permutasi = [0, 1, 2];
    } else {
      permutasi = [0, 1, 2, 3];
      permutasi = shuffleArray(permutasi);
    }

    const opsiTampil = permutasi.map(idx => opsiAsli[idx]);

    soalOut.push({
      id,
      stimulus_id: stimulusId,
      tipe_soal: tipe,
      pertanyaan,
      indikator_tka: indikator,
      level,
      opsi: opsiTampil,
      opsiAsli,
      opsiAsliIdx: permutasi,
      kunciRaw,
      alternatif,
      pembahasan,
    });
  }

  const stimuliOut: StimulusK6[] = [];
  const sudah = new Set<string>();
  for (const q of soalOut) {
    const sid = q.stimulus_id;
    if (!sid || sudah.has(sid)) continue;
    if (stimuli[sid]) {
      stimuliOut.push({
        id: sid,
        jenis: stimuli[sid].jenis,
        isi: stimuli[sid].isi,
      });
      sudah.add(sid);
    }
  }

  return { questions: soalOut, stimuli: stimuliOut };
}

export async function tkaBuatAttempt_(
  username: string,
  mapel: string,
  jenis: string,
  paket: PaketSusun,
  durasiMenit: number,
  metadata?: { mode?: string; bab?: string[] }
): Promise<PubAttempt> {
  const mulaiPada = new Date().toISOString();
  const attemptId = randomBytes(8).toString('hex');

  const paketSimpan = {
    mapel,
    jenis,
    durasiMenit,
    mulaiPada,
    totalSoal: paket.questions.length,
    questions: paket.questions,
    stimuli: paket.stimuli,
    ...(metadata?.mode !== undefined ? { mode: metadata.mode } : {}),
    ...(metadata?.bab !== undefined ? { bab: metadata.bab } : {}),
  };

  const sql = `INSERT INTO percobaan (attempt_id, username, mapel, jenis, paket_json, jawaban_json, skor, skor_per_indikator_json, mulai_pada, selesai_pada, terlambat)
               VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8::jsonb, $9, $10, $11)`;
  await query(sql, [
    attemptId,
    username,
    mapel,
    jenis,
    JSON.stringify(paketSimpan),
    null,
    null,
    null,
    mulaiPada,
    null,
    false,
  ]);

  const qPub: PubQuestion[] = paket.questions.map(q => ({
    id: q.id,
    stimulus_id: q.stimulus_id || '',
    tipe_soal: q.tipe_soal,
    pertanyaan: q.pertanyaan,
    opsi: [...q.opsi],
    indikator_tka: q.indikator_tka,
    level: q.level,
  }));

  return {
    attemptId,
    mapel,
    jenis,
    durasiMenit,
    totalSoal: qPub.length,
    stimuli: paket.stimuli.map(s => ({ ...s })),
    questions: qPub,
  };
}

export async function tkaCariAttemptTx(client: PoolClient, attemptId: string, username: string): Promise<AttemptDb | null> {
  const sql = `SELECT attempt_id, username, mapel, jenis, paket_json, jawaban_json, skor, skor_per_indikator_json, mulai_pada, selesai_pada, terlambat
               FROM percobaan
               WHERE attempt_id = $1 AND username = $2`;
  const res = await client.query<AttemptRow>(sql, [attemptId, username]);
  const rows = res.rows;
  if (rows.length === 0) return null;

  const row = rows[0];
  const toStr = (v: unknown) => typeof v === 'string' ? v : (v instanceof Date ? v.toISOString() : '');
  const toNumNullable = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return v;
    if (typeof v === 'string') {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };
  const toBool = (v: unknown) => v === true || v === 'true' || Number(v) === 1;
  const toIso = (v: unknown): string | null => {
    if (v instanceof Date) return v.toISOString();
    if (typeof v === 'string') return v;
    return null;
  };

  return {
    attempt_id: toStr(row.attempt_id),
    username: toStr(row.username),
    mapel: toStr(row.mapel),
    jenis: toStr(row.jenis),
    paket_json: row.paket_json,
    jawaban_json: row.jawaban_json === null || row.jawaban_json === undefined ? null : row.jawaban_json,
    skor: toNumNullable(row.skor),
    skor_per_indikator_json: row.skor_per_indikator_json === null || row.skor_per_indikator_json === undefined ? null : row.skor_per_indikator_json,
    mulai_pada: toIso(row.mulai_pada) ?? '',
    selesai_pada: row.selesai_pada === null || row.selesai_pada === undefined ? null : toIso(row.selesai_pada),
    terlambat: toBool(row.terlambat),
  };
}

export function tkaSkorSatu_(soal: SoalK6Internal, jawaban: unknown): boolean {
  const tipe = soal.tipe_soal;

  if (tipe === 'isian') {
    if (typeof jawaban !== 'string') return false;
    if (!jawaban.trim()) return false;
    return isianJawabanBenar(jawaban, soal.kunciRaw, soal.alternatif);
  }

  const permutasi = soal.opsiAsliIdx || [0, 1, 2, 3];

  if (tipe === 'pg') {
    if (!soal.kunciRaw) return false;
    const kunciArr = tkaParseKunciHuruf_(soal.kunciRaw);
    if (kunciArr.length !== 1) return false;
    const kunciHuruf = kunciArr[0];
    if (typeof jawaban !== 'number' || jawaban < 0 || jawaban > 3 || Math.floor(jawaban) !== jawaban) return false;
    const idxAsli = permutasi[jawaban];
    const hurufPilih = ['A', 'B', 'C', 'D'][idxAsli];
    return hurufPilih === kunciHuruf;
  }

  if (tipe === 'mcma') {
    if (!soal.kunciRaw) return false;
    const kunciSet = tkaParseKunciHuruf_(soal.kunciRaw);
    if (kunciSet.length === 0) return false;
    if (!Array.isArray(jawaban) || jawaban.length === 0) return false;

    const pilihSet = new Set<string>();
    for (const j of jawaban) {
      if (typeof j !== 'number' || j < 0 || j > 3 || Math.floor(j) !== j) return false;
      const idxAsli = permutasi[j];
      pilihSet.add(['A', 'B', 'C', 'D'][idxAsli]);
    }

    if (pilihSet.size !== kunciSet.length) return false;
    for (const k of kunciSet) {
      if (!pilihSet.has(k)) return false;
    }
    return true;
  }

  if (tipe === 'kategori') {
    if (!soal.kunciRaw) return false;
    const kunciKat = tkaParseKunciKategori_(soal.kunciRaw);
    if (kunciKat.length !== 3) return false;
    if (!Array.isArray(jawaban) || jawaban.length !== 3) return false;

    for (let c = 0; c < 3; c++) {
      const pilih = typeof jawaban[c] === 'string' ? jawaban[c].trim() : '';
      if (pilih !== kunciKat[c]) return false;
    }
    return true;
  }

  return false;
}

export function tkaKunciTampil_(soal: SoalK6Internal): string {
  const kunciRaw = soal.kunciRaw;
  const tipe = soal.tipe_soal;

  if (tipe === 'isian' || tipe === 'kategori') return kunciRaw;

  const perm = soal.opsiAsliIdx || [0, 1, 2, 3];
  const huruf = ['A', 'B', 'C', 'D'];
  const parts = tkaParseKunciHuruf_(kunciRaw);
  if (parts.length === 0) return kunciRaw;

  const hasil: string[] = [];
  for (const p of parts) {
    const idxAsli = huruf.indexOf(p);
    if (idxAsli < 0) return kunciRaw;
    const idxTampil = perm.indexOf(idxAsli);
    if (idxTampil < 0) return kunciRaw;
    hasil.push(huruf[idxTampil]);
  }

  return hasil.join(',');
}

async function latihanGetTopik(body: Body): Promise<ApiEnvelope> {
  const authResult = await requireAuth(body, ['murid']);
  if (!authResult.ok) return err(authResult.code, authResult.message);
  if (!(await bolehJenjang(authResult.ctx.session.username, 'K6'))) {
    return err('FORBIDDEN', PESAN_JENJANG_TERKUNCI);
  }

  const mapel = body.mapel;
  if (typeof mapel !== 'string' || !['mtk', 'bi', 'ipas', 'pp', 'inggris', 'pai', 'pjok'].includes(mapel)) {
    return err('VALIDATION', 'mapel harus salah satu dari: mtk, bi, ipas, pp, inggris, pai, pjok.');
  }

  const bank = await latihanBacaBankSekali_(mapel);
  const daftarIsi = await latihanBacaDaftarIsi_(mapel);
  const modes = await latihanBacaMode_(mapel);

  const urutanBab: string[] = [];
  const sudahBab = new Set<string>();
  for (const bab of daftarIsi.urutanBab) {
    if (bank.perBab[bab]) {
      urutanBab.push(bab);
      sudahBab.add(bab);
    }
  }

  const bankBabUrut: string[] = [];
  const bankBabSet = new Set<string>();
  for (const row of bank.rows) {
    if (!bankBabSet.has(row.bab)) {
      bankBabSet.add(row.bab);
      bankBabUrut.push(row.bab);
    }
  }
  for (const bab of bankBabUrut) {
    if (!sudahBab.has(bab) && bank.perBab[bab]) {
      urutanBab.push(bab);
      sudahBab.add(bab);
    }
  }

  const babOut: Array<{
    bab: string;
    sumber_id: string;
    subbab: Array<{ subbab: string; jumlah: number }>;
    jumlah: number;
  }> = [];
  const sumberAda = new Set<string>();

  for (const babJudul of urutanBab) {
    const jumlah = bank.perBab[babJudul] || 0;
    if (jumlah <= 0) continue;

    const sumberId = bank.perBabSumber[babJudul] || '';
    sumberAda.add(sumberId);

    const subUrut: string[] = [];
    const subSet = new Set<string>();
    const subDariDI = daftarIsi.subbabPerBab[babJudul] || [];

    for (const sub of subDariDI) {
      const kunci = babJudul + '|' + sub;
      if (bank.perStrata[kunci]) {
        subUrut.push(sub);
        subSet.add(sub);
      }
    }

    for (const row of bank.rows) {
      if (row.bab !== babJudul) continue;
      if (!subSet.has(row.subbab)) {
        subSet.add(row.subbab);
        subUrut.push(row.subbab);
      }
    }

    const subOut = subUrut.map(sub => ({
      subbab: sub,
      jumlah: (bank.perStrata[babJudul + '|' + sub] || []).length,
    }));

    babOut.push({ bab: babJudul, sumber_id: sumberId, subbab: subOut, jumlah });
  }

  if (babOut.length === 0) {
    return err('LATIHAN_BELUM_ADA', 'Belum ada soal latihan untuk mapel ini.');
  }

  const urutSumber = ['gakko-vol1', 'gakko-vol2', 'dicky', 'bi-rev2025', 'ipas-rev2025', 'pp-2023', 'inggris-nusantara-2024', 'pai-2022', 'pjok-rev2025'];
  const bukuOut = urutSumber
    .filter(sid => sumberAda.has(sid))
    .map(sid => ({ sumber_id: sid, judul: latihanJudulBuku_(sid) }));

  const modeOut = modes.map(md => {
    let jml = 0;
    for (const babJudul of md.bab) jml += bank.perBab[babJudul] || 0;
    return {
      id: md.mode,
      label: latihanLabelMode_(md.mode),
      bab: [...md.bab],
      jumlah: jml,
    };
  });

  return ok({
    mapel,
    buku: bukuOut,
    bab: babOut,
    mode: modeOut,
  });
}

async function latihanGetPaket(body: Body): Promise<ApiEnvelope> {
  const authResult = await requireAuth(body, ['murid']);
  if (!authResult.ok) return err(authResult.code, authResult.message);
  if (!(await bolehJenjang(authResult.ctx.session.username, 'K6'))) {
    return err('FORBIDDEN', PESAN_JENJANG_TERKUNCI);
  }
  const username = authResult.ctx.session.username;

  const mapel = body.mapel;
  if (typeof mapel !== 'string' || !['mtk', 'bi', 'ipas', 'pp', 'inggris', 'pai', 'pjok'].includes(mapel)) {
    return err('VALIDATION', 'mapel harus salah satu dari: mtk, bi, ipas, pp, inggris, pai, pjok.');
  }

  let mode = body.mode;
  if (mode === undefined || mode === null || mode === '') mode = 'per-bab';
  else if (typeof mode !== 'string') return err('VALIDATION', 'mode harus string.');

  if (
    mode !== 'per-bab' &&
    mode !== 'perbab' &&
    mode !== 'uts-ganjil' &&
    mode !== 'uas-ganjil' &&
    mode !== 'uts-genap' &&
    mode !== 'uas-genap'
  ) {
    return err('VALIDATION', 'mode tidak valid.');
  }

  const babInputRaw = body.bab;
  if (!Array.isArray(babInputRaw) || babInputRaw.length === 0) {
    return err('VALIDATION', 'bab harus array judul tidak kosong.');
  }

  const babDipilih: string[] = [];
  const babSet = new Set<string>();
  for (const item of babInputRaw) {
    if (typeof item !== 'string' || !item.trim()) {
      return err('VALIDATION', 'bab berisi judul tidak valid.');
    }
    const judul = item.trim();
    if (!babSet.has(judul)) {
      babSet.add(judul);
      babDipilih.push(judul);
    }
  }

  const jumlahNum = Number(body.jumlah);
  if (jumlahNum !== 10 && jumlahNum !== 15 && jumlahNum !== 20) {
    return err('VALIDATION', 'jumlah harus 10, 15, atau 20.');
  }

  const bank = await latihanBacaBankSekali_(mapel);

  for (const judul of babDipilih) {
    if (!bank.perBab[judul]) {
      return err('VALIDATION', 'Bab tidak dikenal: ' + judul);
    }
  }

  const fitur = fiturBerbayarLatihan(mode as string, babDipilih.length);
  if (fitur) {
    const gate = await withTransaction(async (client) =>
      butuhPremium(client, username, 'K6', { fitur }),
    );
    if (!gate.boleh) {
      return err(
        'PREMIUM_REQUIRED',
        'Fitur ini berbayar untuk Kelas 6. Masa trial 7 hari kamu sudah habis \u2014 minta wali untuk berlangganan.',
      );
    }
  }

  const poolRows: BarisBankK6[] = [];
  for (const row of bank.rows) {
    if (babSet.has(row.bab)) poolRows.push(row);
  }

  const sudahBenarMap = await riwayatSudahBenar6_(username, babSet);
  const poolSegar: BarisBankK6[] = [];
  const poolBenar: Array<{ row: BarisBankK6; id: string; waktu: string }> = [];

  for (const row of poolRows) {
    const id = row.id;
    if (id && Object.prototype.hasOwnProperty.call(sudahBenarMap, id)) {
      poolBenar.push({ row, id, waktu: sudahBenarMap[id] });
    } else {
      poolSegar.push(row);
    }
  }

  poolBenar.sort((a, b) => {
    if (a.waktu < b.waktu) return -1;
    if (a.waktu > b.waktu) return 1;
    return 0;
  });

  const poolHasil = [...poolSegar];
  if (poolHasil.length < jumlahNum) {
    for (const item of poolBenar) {
      if (poolHasil.length >= jumlahNum) break;
      poolHasil.push(item.row);
    }
  }

  const poolTotal = poolHasil.length;
  const kurang = poolTotal < jumlahNum;
  const target = Math.min(jumlahNum, poolTotal);
  const kelompokkanStimulus = mapel === 'bi';
  const maxIsian = Math.min(Math.floor(jumlahNum / 3), 5);

  let terpilih = latihanSampling_(poolHasil, target, kelompokkanStimulus);
  const capRes = latihanTegakkanCapIsian_(terpilih, poolHasil, maxIsian, babDipilih);
  terpilih = capRes.rows;
  const isianCapBestEffort = capRes.bestEffort;

  const petaAsal: Record<string, { bab: string; subbab: string }> = {};
  for (const b of terpilih) {
    if (b.id) petaAsal[b.id] = { bab: b.bab, subbab: b.subbab };
  }

  const stimuli = await tkaReadStimulus_();
  const paket = tkaSusunPaket_(terpilih, stimuli, {
    jumlahTarget: terpilih.length,
    kelompokkanPerStimulus: false,
    maxIsian,
  });

  if (mapel === 'bi') latihanRegroupBI_(paket);

  for (const q of paket.questions) {
    const asal = petaAsal[q.id] || { bab: '', subbab: '' };
    q.bab = asal.bab;
    q.subbab = asal.subbab;
  }

  const pub = await tkaBuatAttempt_(username, mapel, 'latihan', paket, 0, {
    mode: mode as string,
    bab: babDipilih.slice(),
  });

  for (const q of pub.questions) {
    const asal = petaAsal[q.id] || { bab: '', subbab: '' };
    q.bab = asal.bab;
    q.subbab = asal.subbab;
  }

  pub.mode = mode as string;
  pub.bab = babDipilih.slice();
  pub.jumlahDiminta = jumlahNum;
  pub.jumlahDiberi = terpilih.length;
  pub.kurang = kurang;
  if (isianCapBestEffort) pub.isianCapBestEffort = true;

  return ok(pub as unknown as Record<string, unknown>);
}

async function latihanSubmit(body: Body): Promise<ApiEnvelope> {
  const authResult = await requireAuth(body, ['murid']);
  if (!authResult.ok) return err(authResult.code, authResult.message);
  if (!(await bolehJenjang(authResult.ctx.session.username, 'K6'))) {
    return err('FORBIDDEN', PESAN_JENJANG_TERKUNCI);
  }
  const username = authResult.ctx.session.username;

  const attemptId = body.attemptId;
  if (typeof attemptId !== 'string' || !attemptId) {
    return err('VALIDATION', 'attemptId wajib diisi.');
  }

  const jawabanRaw = body.jawaban;
  if (!isRecord(jawabanRaw)) {
    return err('VALIDATION', 'jawaban harus objek { questionId: nilai }.');
  }
  const jawaban = jawabanRaw as Record<string, unknown>;

  const durasiClient = normalisasiDurasiDetik(body.durasiDetik);
  const waktuMap = normalisasiWaktu(body.waktu, durasiClient);

  try {
    return await withTransaction(async (client: PoolClient) => {
      await client.query('SET LOCAL lock_timeout = \'10s\'');

      const found = await tkaCariAttemptTx(client, attemptId, username);
      if (!found) return err('NOT_FOUND', 'Paket tidak ditemukan.');
      if (found.selesai_pada) return err('VALIDATION', 'Paket ini sudah dikumpulkan.');

      let paket: PaketServer;
      try {
        const paketRaw = found.paket_json;
        if (typeof paketRaw === 'string') {
          paket = JSON.parse(paketRaw) as PaketServer;
        } else if (paketRaw && typeof paketRaw === 'object') {
          paket = paketRaw as PaketServer;
        } else {
          throw new Error('invalid paket_json');
        }
      } catch {
        return err('INTERNAL', 'Data paket rusak. Hubungi admin.');
      }

      if (!paket || !Array.isArray(paket.questions) || paket.questions.length === 0) {
        return err('INTERNAL', 'Data paket tidak lengkap. Hubungi admin.');
      }

      const topikSet = new Set<string>();
      const babPaket = (paket as { bab?: unknown }).bab;
      if (Array.isArray(babPaket) && babPaket.length > 0) {
        for (const b of babPaket) {
          if (typeof b === 'string' && b) topikSet.add(b);
        }
      } else {
        for (const q of paket.questions) {
          const b = (q as unknown as { bab?: unknown }).bab;
          if (typeof b === 'string' && b) topikSet.add(b);
        }
      }
      const fitur = fiturBerbayarLatihan(paket.mode ?? 'per-bab', topikSet.size);
      if (fitur) {
        const gate = await butuhPremium(client, username, 'K6', { fitur });
        if (!gate.boleh) {
          return err(
            'PREMIUM_REQUIRED',
            'Fitur ini berbayar untuk Kelas 6. Masa trial 7 hari kamu sudah habis \u2014 minta wali untuk berlangganan.',
          );
        }
      }

      const total = paket.questions.length;
      let benar = 0;
      const perIndikator: Record<string, { benar: number; total: number }> = {};
      const hasil: Array<{ id: string; benar: boolean; kunci: string; pembahasan: string }> = [];

      for (const q of paket.questions) {
        const ind = q.indikator_tka || '';
        if (!perIndikator[ind]) perIndikator[ind] = { benar: 0, total: 0 };
        perIndikator[ind].total += 1;

        const jawab = jawaban[q.id];
        const okSatu = jawab !== undefined && jawab !== null ? tkaSkorSatu_(q, jawab) : false;

        if (okSatu) {
          benar += 1;
          perIndikator[ind].benar += 1;
        }

        hasil.push({
          id: q.id,
          benar: okSatu,
          kunci: tkaKunciTampil_(q),
          pembahasan: q.pembahasan || '',
        });
      }

      const skor = Math.round((benar / total) * 1000) / 10;
      const selesaiPada = new Date().toISOString();
      const mulaiMs = new Date(paket.mulaiPada || '').getTime();
      const selesaiMs = new Date(selesaiPada).getTime();
      const durasiMenit = Number(paket.durasiMenit || 0);
      let terlambat = false;

      if (durasiMenit > 0 && !isNaN(mulaiMs) && !isNaN(selesaiMs)) {
        terlambat = (selesaiMs - mulaiMs) > durasiMenit * 60 * 1000;
      }

      await client.query(
        `UPDATE percobaan
         SET jawaban_json = $1::jsonb,
             skor = $2,
             skor_per_indikator_json = $3::jsonb,
             selesai_pada = $4,
             terlambat = $5
         WHERE attempt_id = $6 AND username = $7`,
        [
          JSON.stringify(jawaban),
          skor,
          JSON.stringify(perIndikator),
          selesaiPada,
          terlambat,
          attemptId,
          username,
        ]
      );

      const benarMap: Record<string, boolean> = {};
      for (const h of hasil) benarMap[h.id] = h.benar;

      const urutBab: string[] = [];
      const agregat: Record<string, { bab: string; benar: number; total: number }> = {};
      for (const q of paket.questions) {
        const babQ = q.bab || '';
        if (!babQ) continue;
        if (!agregat[babQ]) {
          agregat[babQ] = { bab: babQ, benar: 0, total: 0 };
          urutBab.push(babQ);
        }
        agregat[babQ].total += 1;
        if (benarMap[q.id]) agregat[babQ].benar += 1;
      }

      const perBab = urutBab.length ? urutBab.map(bab => agregat[bab]) : [];

      try {
        const babById: Record<string, string> = {};
        for (const q of paket.questions) babById[q.id] = q.bab || '';

        for (const item of hasil) {
          const babSoal = babById[item.id] || '';
          await client.query(
            `INSERT INTO riwayat_jawaban (username, question_id, topic_id, benar, dijawab_pada)
             VALUES ($1, $2, $3, $4, $5)`,
            [username, item.id, babSoal, item.benar, selesaiPada]
          );
        }
      } catch {
        // Pencatatan riwayat tidak boleh menggagalkan submit.
      }

      let durasiDetik: number | null = null;
      if (!isNaN(mulaiMs) && !isNaN(selesaiMs) && selesaiMs >= mulaiMs) {
        durasiDetik = Math.round((selesaiMs - mulaiMs) / 1000);
      }

      let dijawabCount = 0;
      for (const q of paket.questions) {
        const idq = q.id;
        const val = jawaban[idq];
        if (val === undefined || val === null) continue;
        if (typeof val === 'string' && !val.trim()) continue;
        dijawabCount += 1;
      }

      const rataDetikPerSoal = durasiDetik !== null && dijawabCount > 0
        ? durasiDetik / dijawabCount
        : null;

      const hasilWithDetik = hasil.map(item => ({
        ...item,
        detik: ambilDetik(waktuMap, item.id),
      }));

      const babWaktuAgg: Record<string, { sum: number; n: number }> = {};
      for (const b of perBab) babWaktuAgg[b.bab] = { sum: 0, n: 0 };

      for (const q of paket.questions) {
        const babW = q.bab || '';
        if (!babW || !babWaktuAgg[babW]) continue;
        const idw = q.id;
        const val = jawaban[idw];
        if (val === undefined || val === null) continue;
        if (typeof val === 'string' && !val.trim()) continue;
        const dw = ambilDetik(waktuMap, idw);
        if (dw === null) continue;
        babWaktuAgg[babW].sum += dw;
        babWaktuAgg[babW].n += 1;
      }

      const perBabFinal = perBab.map(b => ({
        bab: b.bab,
        benar: b.benar,
        total: b.total,
        rataDetikPerSoal: babWaktuAgg[b.bab]?.n
          ? babWaktuAgg[b.bab].sum / babWaktuAgg[b.bab].n
          : null,
      }));

      return ok({
        skor,
        benar,
        total,
        terlambat,
        skorPerIndikator: perIndikator,
        hasil: hasilWithDetik,
        perBab: perBabFinal,
        durasiDetik,
        rataDetikPerSoal,
      });
    });
  } catch (e) {
    if (isBusyError(e)) return err('BUSY', 'Server sibuk, coba lagi sebentar.');
    throw e;
  }
}

export type LatihanK6Action = 'latihan.getTopik' | 'latihan.getPaket' | 'latihan.submit';

export const latihanK6Handlers: Record<LatihanK6Action, (body: Body) => Promise<ApiEnvelope>> = {
  'latihan.getTopik': latihanGetTopik,
  'latihan.getPaket': latihanGetPaket,
  'latihan.submit': latihanSubmit,
};
