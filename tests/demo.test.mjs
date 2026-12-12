import { test } from 'node:test';
import assert from 'node:assert/strict';

// Slice 6 demo tanpa login: unit penilaian lokal + validasi handler.
// Tanpa DB (handler demo hanya membaca set_demo; validasi diuji lewat
// penolakan sebelum query untuk pilihan tidak valid tidak dipakai di sini
// karena query tetap butuh DB — yang diuji murni logika penilaian).

const demo = await import('../src/lib/demo.ts');
const {
  demoSoalBenar,
  demoSudahDijawab,
  nilaiDemo,
  isianDemoBenar,
  deteksiKategoriDemo,
  demoMapelList,
} = demo;

const pg = { v: 1, id: 'pg1', tipe: 'pg', pertanyaan: '2+2?', stimulus: null, opsi: ['3', '4', '5', '6'], kunci: 1, alternatif: [], pembahasan: '2+2=4', konteks: '' };
const isian = { v: 1, id: 'is1', tipe: 'isian', pertanyaan: 'Setengah?', stimulus: null, opsi: [], kunci: '0,5', alternatif: ['setengah'], pembahasan: '', konteks: '' };
const mcma = { v: 1, id: 'mc1', tipe: 'mcma', pertanyaan: 'Pilih genap', stimulus: null, opsi: ['1', '2', '3', '4'], kunci: [1, 3], alternatif: [], pembahasan: '', konteks: '' };
const kategori = { v: 1, id: 'kt1', tipe: 'kategori', pertanyaan: 'Tentukan', stimulus: null, opsi: ['P1: A', 'P2: B', 'P3: C'], kunci: ['Benar', 'Salah', 'Benar'], alternatif: [], pembahasan: '', konteks: '' };

test('demo pg: benar hanya indeks kunci', () => {
  assert.equal(demoSoalBenar(pg, 1), true);
  assert.equal(demoSoalBenar(pg, 0), false);
  assert.equal(demoSoalBenar(pg, undefined), false);
});

test('demo isian: normalisasi sama dengan server', () => {
  assert.equal(isianDemoBenar('1/2', '0,5', []), true);
  assert.equal(isianDemoBenar('setengah', '0,5', ['setengah']), true);
  assert.equal(isianDemoBenar('1.000', '1000', []), true);
  assert.equal(demoSoalBenar(isian, '0.5'), true);
  assert.equal(demoSoalBenar(isian, ''), false);
});

test('demo mcma: himpunan harus persis sama', () => {
  assert.equal(demoSoalBenar(mcma, [3, 1]), true);
  assert.equal(demoSoalBenar(mcma, [1]), false);
  assert.equal(demoSoalBenar(mcma, [1, 3, 0]), false);
  assert.equal(demoSoalBenar(mcma, []), false);
});

test('demo kategori: semua pernyataan harus tepat', () => {
  assert.equal(demoSoalBenar(kategori, ['Benar', 'Salah', 'Benar']), true);
  assert.equal(demoSoalBenar(kategori, ['Benar', 'Benar', 'Benar']), false);
  assert.equal(demoSoalBenar(kategori, ['Benar', 'Salah']), false);
});

test('demo nilai: skor dari 5 soal', () => {
  const soal = [pg, isian, mcma, kategori, { ...pg, id: 'pg2' }];
  const hasil = nilaiDemo(soal, { pg1: 1, is1: '1/2', mc1: [1, 3], kt1: ['Benar', 'Salah', 'Benar'], pg2: 0 });
  assert.equal(hasil.benar, 4);
  assert.equal(hasil.total, 5);
  assert.equal(hasil.skor, 80);
});

test('demo sudah dijawab per tipe', () => {
  assert.equal(demoSudahDijawab(pg, 0), true);
  assert.equal(demoSudahDijawab(mcma, []), false);
  assert.equal(demoSudahDijawab(kategori, ['Benar', '', 'Salah']), false);
  assert.equal(demoSudahDijawab(isian, '  '), false);
});

test('demo kategori: label Sesuai terdeteksi dari opsi', () => {
  const { labels } = deteksiKategoriDemo([
    'Tentukan Sesuai atau Tidak Sesuai: pernyataan satu',
    'pernyataan dua',
    'pernyataan tiga',
  ]);
  assert.deepEqual(labels, ['Sesuai', 'Tidak Sesuai']);
  const biasa = deteksiKategoriDemo(['P1: A', 'P2: B', 'P3: C']);
  assert.deepEqual(biasa.labels, ['Benar', 'Salah']);
});

test('demo mapel: TKA hanya MTK/BI, K4 sembilan mapel', () => {
  assert.equal(demoMapelList('K4', 'mapel').length, 9);
  assert.equal(demoMapelList('K6', 'mapel').length, 7);
  assert.deepEqual(demoMapelList('K6', 'tka').map((m) => m.id), ['mtk', 'bi']);
});
