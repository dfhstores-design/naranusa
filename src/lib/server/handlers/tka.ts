import { err, ok, type ApiEnvelope } from '../errors.ts';
import { query, withTransaction } from '../db.ts';
import { requireAuth } from '../auth.ts';
import { bolehJenjang, butuhPremium, PESAN_JENJANG_TERKUNCI } from '../premium.ts';
import { shuffleArray } from './latihan.ts';
import {
  tkaSusunPaket_,
  tkaBuatAttempt_,
  tkaCariAttemptTx,
  tkaSkorSatu_,
  tkaKunciTampil_,
  tkaReadStimulus_,
  type BarisBankK6,
  type SoalK6Internal,
} from './latihan-k6.ts';

type Body = Record<string, unknown>;

function stringFromBody(body: Body, key: string): string {
  const v = body[key];
  return typeof v === 'string' ? v : '';
}

function optionalStringFromBody(body: Body, key: string): string | null {
  const v = body[key];
  if (typeof v === 'string' && v.trim() !== '') return v.trim();
  return null;
}

interface BankRowDb {
  id: string | null;
  mapel: string | null;
  mode: string | null;
  status: string | null;
  bab: string | null;
  subbab: string | null;
  sumber: string | null;
  tipe_soal: string | null;
  stimulus_id: string | null;
  pertanyaan: string | null;
  indikator_tka: string | null;
  level: string | null;
  kunci: string | null;
  pembahasan: string | null;
  alternatif: string | null;
  opsi_a: string | null;
  opsi_b: string | null;
  opsi_c: string | null;
  opsi_d: string | null;
  paket: string | null;
}

async function tkaReadBankTka_(mapel: string): Promise<BarisBankK6[]> {
  const result = await query(
    `SELECT id,
            mapel,
            mode,
            status,
            bab,
            subbab,
            sumber,
            tipe_soal,
            stimulus_id,
            pertanyaan,
            indikator_tka,
            level,
            kunci,
            pembahasan,
            alternatif,
            opsi_a,
            opsi_b,
            opsi_c,
            opsi_d,
            paket
       FROM bank_soal_kelas6
      WHERE mode = 'tka'
        AND lower(mapel) = lower($1)
        AND status = 'lolos'
      ORDER BY id ASC`,
    [mapel],
  );

  const rows = result.rows as unknown as BankRowDb[];

  return rows.map((row): BarisBankK6 => ({
    id: row.id ?? '',
    mapel: row.mapel ?? '',
    mode: row.mode ?? '',
    status: row.status ?? '',
    bab: row.bab ?? '',
    subbab: row.subbab ?? '',
    sumberId: row.sumber ?? '',
    tipe: row.tipe_soal ?? '',
    stimulus_id: row.stimulus_id ?? '',
    pertanyaan: row.pertanyaan ?? '',
    indikator_tka: row.indikator_tka ?? '',
    level: row.level ?? '',
    kunci: row.kunci ?? '',
    pembahasan: row.pembahasan ?? '',
    alternatif: row.alternatif ?? '',
    opsi_a: row.opsi_a ?? '',
    opsi_b: row.opsi_b ?? '',
    opsi_c: row.opsi_c ?? '',
    opsi_d: row.opsi_d ?? '',
    paket: row.paket ?? '',
  }));
}

function tkaPilihPaketTka(
  bank: BarisBankK6[],
  paketDiminta: string | null,
): { error?: ApiEnvelope; paket?: string; bank?: BarisBankK6[] } {
  const perPaket: Record<string, BarisBankK6[]> = {};
  for (const baris of bank) {
    const p = (baris.paket ?? '').trim() || '1';
    if (!perPaket[p]) perPaket[p] = [];
    perPaket[p].push(baris);
  }

  const daftar = Object.keys(perPaket);
  if (daftar.length === 0) return { error: err('TKA_BELUM_LENGKAP', 'Bank soal TKA kosong.') };

  let dipilih: string;
  if (paketDiminta) {
    dipilih = paketDiminta;
    if (!perPaket[dipilih]) {
      return {
        error: err(
          'VALIDATION',
          `paket "${dipilih}" tidak ditemukan. Paket tersedia: ${daftar.join(', ')}.`,
        ),
      };
    }
  } else {
    dipilih = daftar[Math.floor(Math.random() * daftar.length)];
  }

  return { paket: dipilih, bank: perPaket[dipilih] };
}

type PaketParseResult =
  | { ok: true; paket: { questions: unknown[]; durasiMenit: unknown; mulaiPada: unknown } }
  | { ok: false; reason: 'rusak' | 'tidak_lengkap' };

function parsePaketJson(raw: unknown): PaketParseResult {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ok: false, reason: 'rusak' };
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'rusak' };
  }
  const obj = parsed as { questions?: unknown; durasiMenit?: unknown; mulaiPada?: unknown };
  if (!Array.isArray(obj.questions) || obj.questions.length === 0) {
    return { ok: false, reason: 'tidak_lengkap' };
  }
  return {
    ok: true,
    paket: { questions: obj.questions, durasiMenit: obj.durasiMenit, mulaiPada: obj.mulaiPada },
  };
}

function parseSkorIndikator(raw: unknown): Record<string, { benar: number; total: number }> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: Record<string, { benar: number; total: number }> = {};
  for (const [ind, v] of Object.entries(obj)) {
    if (!v || typeof v !== 'object') continue;
    const vv = v as Record<string, unknown>;
    const total = Number(vv.total) || 0;
    const benar = Number(vv.benar) || 0;
    if (total > 0) out[ind] = { benar, total };
  }
  return out;
}

export type TkaAction = 'tka.getPackage' | 'tka.submit' | 'tka.followUp';

export const tkaHandlers: Record<TkaAction, (body: Body) => Promise<ApiEnvelope>> = {
  'tka.getPackage': async (body) => {
    const auth = await requireAuth(body, ['murid']);
    if (!auth.ok) return err(auth.code, auth.message);
    if (!(await bolehJenjang(auth.ctx.session.username, 'K6'))) {
      return err('FORBIDDEN', PESAN_JENJANG_TERKUNCI);
    }
    const username = auth.ctx.session.username;

    const gate = await withTransaction(async (client) =>
      butuhPremium(client, username, 'K6', { tka: true, fitur: 'tka' }),
    );
    if (!gate.boleh) {
      return err(
        'PREMIUM_REQUIRED',
        gate.info.status === 'habis'
          ? 'TKA butuh paket K6+TKA. Masa trial 7 hari kamu sudah habis \u2014 minta wali untuk berlangganan.'
          : 'TKA butuh paket K6+TKA. Minta wali untuk upgrade (selisih Rp25.000).',
      );
    }

    const mapel = stringFromBody(body, 'mapel');
    if (mapel !== 'bi' && mapel !== 'mtk') {
      return err('VALIDATION', 'mapel harus "bi" atau "mtk".');
    }

    const bank = await tkaReadBankTka_(mapel);
    const bodyPaket = optionalStringFromBody(body, 'paket');
    const pilih = tkaPilihPaketTka(bank, bodyPaket);

    if (pilih.error) return pilih.error;
    const paketDipilih = pilih.paket!;
    const bankTerpilih = pilih.bank!;

    if (bankTerpilih.length < 30) {
      return err(
        'TKA_BELUM_LENGKAP',
        `Soal TKA ${mapel} paket ${paketDipilih} baru tersedia ${bankTerpilih.length} dari 30.`,
      );
    }

    const stimuli = await tkaReadStimulus_();
    const paket = tkaSusunPaket_(bankTerpilih, stimuli, {
      jumlahTarget: 30,
      kelompokkanPerStimulus: mapel === 'bi',
      maxIsian: 5,
    });

    if (paket.questions.length !== 30) {
      return err(
        'TKA_BELUM_LENGKAP',
        `Soal TKA ${mapel} baru tersedia ${paket.questions.length} dari 30.`,
      );
    }

    const pub = await tkaBuatAttempt_(username, mapel, 'tka', paket, 75);
    return ok({ ...pub, paket: paketDipilih });
  },

  'tka.submit': async (body) => {
    const auth = await requireAuth(body, ['murid']);
    if (!auth.ok) return err(auth.code, auth.message);
    if (!(await bolehJenjang(auth.ctx.session.username, 'K6'))) {
      return err('FORBIDDEN', PESAN_JENJANG_TERKUNCI);
    }
    const username = auth.ctx.session.username;

    const gate = await withTransaction(async (client) =>
      butuhPremium(client, username, 'K6', { tka: true, fitur: 'tka' }),
    );
    if (!gate.boleh) {
      return err(
        'PREMIUM_REQUIRED',
        gate.info.status === 'habis'
          ? 'TKA butuh paket K6+TKA. Masa trial 7 hari kamu sudah habis \u2014 minta wali untuk berlangganan.'
          : 'TKA butuh paket K6+TKA. Minta wali untuk upgrade (selisih Rp25.000).',
      );
    }

    const attemptId = stringFromBody(body, 'attemptId');
    if (!attemptId) return err('VALIDATION', 'attemptId wajib diisi.');

    const jawabanRaw = body.jawaban;
    if (!jawabanRaw || typeof jawabanRaw !== 'object' || Array.isArray(jawabanRaw)) {
      return err('VALIDATION', 'jawaban harus objek { questionId: nilai }.');
    }
    const jawaban = jawabanRaw as Record<string, unknown>;

    try {
      return await withTransaction(async (client) => {
        await client.query("SET LOCAL lock_timeout = '10s'");

        const found = await tkaCariAttemptTx(client, attemptId, username);
        if (!found) return err('NOT_FOUND', 'Paket tidak ditemukan.');

        if (String(found.selesai_pada ?? '')) {
          return err('VALIDATION', 'Paket ini sudah dikumpulkan.');
        }

        const parsedPaket = parsePaketJson(found.paket_json);
        if (!parsedPaket.ok) {
          return err(
            'INTERNAL',
            parsedPaket.reason === 'rusak'
              ? 'Data paket rusak. Hubungi admin.'
              : 'Data paket tidak lengkap. Hubungi admin.',
          );
        }
        const paket = parsedPaket.paket;

        const total = paket.questions.length;
        const perIndikator: Record<string, { benar: number; total: number }> = {};
        const hasil: Array<{ id: string; benar: boolean; kunci: string; pembahasan: string }> = [];
        let benar = 0;

        for (const qRaw of paket.questions) {
          const q = qRaw as SoalK6Internal;
          const ind = String(q.indikator_tka || '');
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
            pembahasan: String(q.pembahasan || ''),
          });
        }

        const skor = Math.round((benar / total) * 1000) / 10;
        const selesaiPada = new Date().toISOString();

        const durasiMenit = Number(paket.durasiMenit);
        const mulaiMs = new Date(String(paket.mulaiPada || '')).getTime();
        const selesaiMs = new Date(selesaiPada).getTime();
        let terlambat = false;
        if (durasiMenit > 0 && !Number.isNaN(mulaiMs) && !Number.isNaN(selesaiMs)) {
          terlambat = (selesaiMs - mulaiMs) > durasiMenit * 60 * 1000;
        }

        await client.query(
          `UPDATE percobaan
           SET jawaban_json = $1::jsonb,
               skor = $2,
               skor_per_indikator_json = $3::jsonb,
               selesai_pada = $4::timestamptz,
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
          ],
        );

        return ok({ skor, benar, total, terlambat, skorPerIndikator: perIndikator, hasil });
      });
    } catch (ex) {
      if ((ex as { code?: string })?.code === '55P03') {
        return err('BUSY', 'Server sibuk, coba lagi sebentar.');
      }
      throw ex;
    }
  },

  'tka.followUp': async (body) => {
    const auth = await requireAuth(body, ['murid']);
    if (!auth.ok) return err(auth.code, auth.message);
    if (!(await bolehJenjang(auth.ctx.session.username, 'K6'))) {
      return err('FORBIDDEN', PESAN_JENJANG_TERKUNCI);
    }
    const username = auth.ctx.session.username;

    const gate = await withTransaction(async (client) =>
      butuhPremium(client, username, 'K6', { tka: true, fitur: 'tka' }),
    );
    if (!gate.boleh) {
      return err(
        'PREMIUM_REQUIRED',
        gate.info.status === 'habis'
          ? 'TKA butuh paket K6+TKA. Masa trial 7 hari kamu sudah habis \u2014 minta wali untuk berlangganan.'
          : 'TKA butuh paket K6+TKA. Minta wali untuk upgrade (selisih Rp25.000).',
      );
    }

    const mapel = stringFromBody(body, 'mapel');
    if (mapel !== 'bi' && mapel !== 'mtk') {
      return err('VALIDATION', 'mapel harus "bi" atau "mtk".');
    }

    const attemptResult = await query(
      `SELECT skor_per_indikator_json
       FROM percobaan
       WHERE username = $1 AND mapel = $2 AND jenis = 'tka' AND selesai_pada IS NOT NULL
       ORDER BY mulai_pada DESC, selesai_pada DESC
       LIMIT 1`,
      [username, mapel],
    );

    const attemptRow = attemptResult.rows[0] as { skor_per_indikator_json?: unknown } | undefined;
    if (!attemptRow) {
      return err('VALIDATION', 'Kerjakan simulasi TKA dulu sebelum latihan lanjutan.');
    }

    const skorInd = parseSkorIndikator(attemptRow.skor_per_indikator_json);

    const rasio: Array<{ indikator: string; rasio: number }> = [];
    for (const [ind, v] of Object.entries(skorInd)) {
      if (v.total > 0) rasio.push({ indikator: ind, rasio: v.benar / v.total });
    }
    rasio.sort((a, b) => {
      if (a.rasio !== b.rasio) return a.rasio - b.rasio;
      return a.indikator < b.indikator ? -1 : a.indikator > b.indikator ? 1 : 0;
    });

    const bank = await tkaReadBankTka_(mapel);
    if (bank.length === 0) {
      return err('TKA_BELUM_LENGKAP', `Bank soal TKA ${mapel} kosong.`);
    }

    const perInd: Record<string, BarisBankK6[]> = {};
    for (const b of bank) {
      const ind = b.indikator_tka;
      if (!perInd[ind]) perInd[ind] = [];
      perInd[ind].push(b);
    }

    const prioritas: string[] = [];
    for (const r of rasio) {
      if (perInd[r.indikator] && !prioritas.includes(r.indikator)) prioritas.push(r.indikator);
    }
    for (const ind of Object.keys(perInd)) {
      if (!prioritas.includes(ind)) prioritas.push(ind);
    }

    const terpilih: BarisBankK6[] = [];
    const terpakai: Record<string, boolean> = {};
    const jumlahTarget = 5;

    for (const ind of prioritas) {
      if (terpilih.length >= jumlahTarget) break;
      const kandidat = perInd[ind] || [];
      const pool = kandidat.filter((b) => {
        const id = b.id;
        return id && !terpakai[id];
      });
      if (pool.length === 0) continue;
      const poolAcak = shuffleArray(pool);
      const chosen = poolAcak[0];
      terpilih.push(chosen);
      terpakai[chosen.id] = true;
    }

    if (terpilih.length < jumlahTarget) {
      const sisa = bank.filter((b) => {
        const id = b.id;
        return id && !terpakai[id];
      });
      const sisaAcak = shuffleArray(sisa);
      for (const b of sisaAcak) {
        if (terpilih.length >= jumlahTarget) break;
        terpilih.push(b);
        terpakai[b.id] = true;
      }
    }

    if (terpilih.length === 0) {
      return err('TKA_BELUM_LENGKAP', `Belum ada soal TKA ${mapel} untuk latihan lanjutan.`);
    }

    const stimuli = await tkaReadStimulus_();
    const paket = tkaSusunPaket_(terpilih, stimuli, {
      jumlahTarget: terpilih.length,
      kelompokkanPerStimulus: false,
      maxIsian: 5,
    });

    const pub = await tkaBuatAttempt_(username, mapel, 'followup', paket, 15);
    return ok(pub as unknown as Record<string, unknown>);
  },
};
