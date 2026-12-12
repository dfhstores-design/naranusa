import { test } from 'node:test';
import assert from 'node:assert/strict';

// Perbaikan beta tester 12 Des 2026: "Soal yang butuh perhatian" harus
// menampilkan semua soal salah bila jumlahnya <= 3, termasuk yang detiknya
// null / belum dijawab (kasus nyata Soal 2, 5 tampil, Soal 10 hilang).
const { pilihButuhPerhatian } = await import('../src/lib/perhatian.ts');

const h = (id, benar, jawabanmu, detik) => ({ id, benar, jawabanmu, detik });

test('perhatian: 3 salah termasuk detik null semua tampil', () => {
  const hasil = [
    h('s1', true, 'A', 5), h('s2', false, 'B', 40), h('s3', true, 'A', 5),
    h('s5', false, 'C', 3), h('s10', false, 'D', null),
  ];
  assert.deepEqual(pilihButuhPerhatian(hasil).map((x) => x.id), ['s2', 's5', 's10']);
});

test('perhatian: belum dijawab ikut tampil', () => {
  const hasil = [h('s1', false, null, null), h('s2', true, 'A', 5)];
  assert.deepEqual(pilihButuhPerhatian(hasil).map((x) => x.id), ['s1']);
});

test('perhatian: lebih dari 3 salah -> maks 3, belum dijawab + lambat + cepat', () => {
  const hasil = [
    h('a', false, 'A', 100), h('b', false, 'B', 90), h('c', false, 'C', 2),
    h('d', false, null, null), h('e', false, 'D', 50), h('f', true, 'A', 5),
  ];
  const pilih = pilihButuhPerhatian(hasil).map((x) => x.id);
  assert.equal(pilih.length, 3);
  assert.ok(pilih.includes('d'));
  assert.ok(pilih.includes('a'));
});

test('perhatian: tidak ada salah -> kosong', () => {
  assert.deepEqual(pilihButuhPerhatian([h('a', true, 'A', 5)]), []);
});
