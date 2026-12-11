import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';

import { query } from '../src/lib/server/db.ts';
import {
  verifikasiSignatureLynk,
  validNilaiPengaturan,
  simpanPembayaranLynk,
  jalankanPengingatH3,
} from '../src/lib/server/handlers/langganan.ts';
import { __setEmailProviderForTest } from '../src/lib/server/email.ts';

const DB_SCHEMA = process.env.DB_SCHEMA || 'naranusa_staging';
const SKIP_DB = !process.env.DATABASE_URL || DB_SCHEMA === 'naranusa';
const dbTest = SKIP_DB ? test.skip : test;

const prefix = `uji-bayar-${randomBytes(4).toString('hex')}`;

// ---------------------------------------------------------------------------
// Data uji signature (nilai contoh, bukan secret asli)
// ---------------------------------------------------------------------------
const GRAND_TOTAL = 100000;
const REF_ID = 'REF-UJI-1';
const MESSAGE_ID = 'msg-uji-1';
const MERCHANT_KEY = 'kunci-uji';
const SIGNATURE = createHash('sha256')
  .update(`${GRAND_TOTAL}${REF_ID}${MESSAGE_ID}${MERCHANT_KEY}`)
  .digest('hex');



// ---------------------------------------------------------------------------
// Provider email palsu untuk tes
// ---------------------------------------------------------------------------
function buatProviderPalsu() {
  const panggilan = { pengingat: 0 };
  const ok = async () => ({ ok: true });
  const provider = {
    sendVerificationEmail: ok,
    sendPasswordResetEmail: ok,
    sendNotifikasiPendaftarBaru: ok,
    sendNotifikasiPembayaran: ok,
    sendLanggananAktif: ok,
    sendPengingatLangganan: async () => {
      panggilan.pengingat += 1;
      return { ok: true };
    },
  };
  return { provider, panggilan };
}

// ---------------------------------------------------------------------------
// Unit test (selalu jalan)
// ---------------------------------------------------------------------------
test('verifikasiSignatureLynk menerima signature yang cocok', () => {
  assert.equal(
    verifikasiSignatureLynk(
      GRAND_TOTAL,
      REF_ID,
      MESSAGE_ID,
      SIGNATURE,
      MERCHANT_KEY
    ),
    true
  );
});

test('verifikasiSignatureLynk menolak signature yang tidak valid', () => {
  const signatureDiubah =
    SIGNATURE.slice(0, -1) + (SIGNATURE.endsWith('0') ? '1' : '0');

  assert.equal(
    verifikasiSignatureLynk(
      GRAND_TOTAL,
      REF_ID,
      MESSAGE_ID,
      signatureDiubah,
      MERCHANT_KEY
    ),
    false
  );
  assert.equal(
    verifikasiSignatureLynk(
      GRAND_TOTAL + 1,
      REF_ID,
      MESSAGE_ID,
      SIGNATURE,
      MERCHANT_KEY
    ),
    false
  );
  assert.equal(
    verifikasiSignatureLynk(GRAND_TOTAL, REF_ID, MESSAGE_ID, 'abc', MERCHANT_KEY),
    false
  );
  assert.equal(
    verifikasiSignatureLynk(GRAND_TOTAL, REF_ID, MESSAGE_ID, SIGNATURE, ''),
    false
  );
});

test('validNilaiPengaturan memvalidasi nilai pengaturan', () => {
  assert.equal(validNilaiPengaturan('switch_custom', true), true);
  assert.equal(validNilaiPengaturan('switch_custom', 'true'), false);

  assert.equal(validNilaiPengaturan('harga_standar_30', null), true);
  assert.equal(validNilaiPengaturan('harga_standar_30', 0), true);
  assert.equal(validNilaiPengaturan('harga_standar_30', 100000000), true);
  assert.equal(validNilaiPengaturan('harga_standar_30', -1), false);
  assert.equal(validNilaiPengaturan('harga_standar_30', 1.5), false);
  assert.equal(validNilaiPengaturan('harga_standar_30', 100000001), false);
  assert.equal(validNilaiPengaturan('harga_standar_30', '50000'), false);

  assert.equal(validNilaiPengaturan('tautan_bayar', null), true);
  assert.equal(
    validNilaiPengaturan('tautan_bayar', 'https://lynk.id/contoh'),
    true
  );
  assert.equal(
    validNilaiPengaturan('tautan_bayar', 'http://lynk.id/contoh'),
    false
  );
  assert.equal(validNilaiPengaturan('tautan_bayar', 'bukan-url'), false);
  assert.equal(
    validNilaiPengaturan('tautan_bayar', 'https://lynk.id/' + 'a'.repeat(500)),
    false
  );

  assert.equal(validNilaiPengaturan('harga_bebas', 50000), false);
});

// ---------------------------------------------------------------------------
// Bersihkan data uji (hanya bila tes DB berjalan)
// ---------------------------------------------------------------------------
if (!SKIP_DB) {
  after(async () => {
    await query(`DELETE FROM pembayaran WHERE ref_id LIKE $1`, [`${prefix}%`]);
    await query(`DELETE FROM langganan WHERE username LIKE $1`, [`${prefix}%`]);
    await query(
      `DELETE FROM wali_murid WHERE pemegang LIKE $1 OR murid LIKE $1`,
      [`${prefix}%`]
    );
    await query(`DELETE FROM akun WHERE username LIKE $1`, [`${prefix}%`]);
    await query(
      `UPDATE pengaturan SET nilai = 'false'::jsonb WHERE kunci = 'switch_custom'`
    );
  });
}

// ---------------------------------------------------------------------------
// Tes DB
// ---------------------------------------------------------------------------
dbTest('simpanPembayaranLynk idempotent untuk refId yang sama', async () => {
  const { provider } = buatProviderPalsu();
  const refId = `${prefix}-ref`;
  const payload = {
    event: 'payment.received',
    data: {
      message_id: 'msg-' + prefix,
      message_data: {
        refId,
        customer: { email: 'wali@contoh.id', name: 'Wali Uji' },
        items: [
          {
            title: 'Langganan Uji',
            utm_params: { utm_content: 'anakuji:K4' },
          },
        ],
        totals: { grandTotal: 90000, customerPay: 100000 },
      },
    },
  };

  __setEmailProviderForTest(provider);
  try {
    const pertama = await simpanPembayaranLynk(payload);
    assert.equal(pertama, true);

    const kedua = await simpanPembayaranLynk(payload);
    assert.equal(kedua, false);

    const { rows } = await query(
      `SELECT produk, jumlah_bayar, utm_content FROM pembayaran WHERE ref_id = $1`,
      [refId]
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].produk, 'Langganan Uji');
    assert.equal(Number(rows[0].jumlah_bayar), 100000);
    assert.equal(rows[0].utm_content, 'anakuji:K4');
  } finally {
    __setEmailProviderForTest(null);
  }
});

dbTest('jalankanPengingatH3 menandai pengingat yang terkirim', async () => {
  const { provider, panggilan } = buatProviderPalsu();
  const akunWali = `${prefix}-wali`;
  const akunMurid = `${prefix}-murid`;

  await query(
    `INSERT INTO akun (username, nama_tampilan, peran, password_hash, salt, hash_ver, email, email_terverifikasi)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [akunWali, 'Wali Uji', 'orang_tua', 'x', '', 'bcrypt-10', 'wali-uji@contoh.id', true]
  );
  await query(
    `INSERT INTO akun (username, nama_tampilan, peran, password_hash, salt, hash_ver, email, email_terverifikasi)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [akunMurid, 'Murid Uji', 'murid', 'x', '', 'bcrypt-10', null, false]
  );
  await query(
    `INSERT INTO wali_murid (pemegang, murid, peran_pemegang, dibuat_oleh)
     VALUES ($1, $2, $3, $4)`,
    [akunWali, akunMurid, 'orang_tua', prefix]
  );
  await query(
    `INSERT INTO langganan (username, jenjang, status, tka, habis_pada, sumber)
     VALUES ($1, $2, $3, $4, now() + interval '2 days', $5)`,
    [akunMurid, 'K4', 'aktif', false, 'bayar']
  );

  try {
    __setEmailProviderForTest(provider);
    await query(
      `INSERT INTO pengaturan (kunci, nilai) VALUES ('switch_custom', 'true'::jsonb)
       ON CONFLICT (kunci) DO UPDATE SET nilai = 'true'::jsonb`
    );

    const hasil = await jalankanPengingatH3();
    const jumlahTerkirim = Array.isArray(hasil)
      ? hasil.length
      : typeof hasil === 'number'
        ? hasil
        : hasil && hasil.terkirim;
    assert.ok(jumlahTerkirim >= 1, 'harus ada pengingat yang terkirim');

    const { rows } = await query(
      `SELECT pengingat_h3_pada FROM langganan WHERE username = $1 AND jenjang = $2`,
      [akunMurid, 'K4']
    );
    assert.ok(rows[0], 'baris langganan uji harus ada');
    assert.ok(rows[0].pengingat_h3_pada, 'pengingat_h3_pada harus terisi');

    const panggilanPertama = panggilan.pengingat;
    await jalankanPengingatH3();
    assert.equal(
      panggilan.pengingat,
      panggilanPertama,
      'pengingat untuk murid itu tidak boleh terkirim ulang'
    );
  } finally {
    await query(
      `UPDATE pengaturan SET nilai = 'false'::jsonb WHERE kunci = 'switch_custom'`
    );
    __setEmailProviderForTest(null);
  }
});
