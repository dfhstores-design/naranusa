// Pemilihan "Soal yang butuh perhatian" (perbaikan beta tester, 12 Des 2026).
//
// Bug lama: soal salah yang detiknya null (mis. waktu per soal terbuang
// normalisasi server karena melebihi durasi paket akibat pembulatan) atau
// yang tidak dijawab ikut tersaring keluar, sehingga dari 3 soal salah
// hanya 2 yang tampil (kasus nyata: Soal 2 dan 5 tampil, Soal 10 hilang).
//
// Aturan baru: semua soal salah adalah kandidat. Bila salah <= 3, tampilkan
// semuanya urut nomor. Bila lebih, prioritaskan belum dijawab, lalu yang
// paling lama, lalu yang paling cepat — maks 3, tanpa duplikat.

export type HasilPerhatian = {
  id: string;
  benar: boolean;
  jawabanmu: string | null;
  detik: number | null;
};

export function pilihButuhPerhatian<T extends HasilPerhatian>(hasil: T[], maks = 3): T[] {
  const salah = hasil.filter((item) => !item.benar);
  if (salah.length <= maks) return salah;

  const belumDijawab = salah.filter((item) => item.jawabanmu === null);
  const berwaktu = salah.filter((item) => item.detik !== null);
  const lambat = [...berwaktu].sort((a, b) => (b.detik ?? 0) - (a.detik ?? 0));
  const cepat = [...berwaktu].sort((a, b) => (a.detik ?? 0) - (b.detik ?? 0));
  const tanpaWaktu = salah.filter((item) => item.jawabanmu !== null && item.detik === null);

  const gabung: T[] = [];
  const tambah = (item: T | undefined) => {
    if (item && !gabung.find((g) => g.id === item.id) && gabung.length < maks) gabung.push(item);
  };
  belumDijawab.forEach(tambah);
  lambat.slice(0, 2).forEach(tambah);
  cepat.slice(0, 1).forEach(tambah);
  // Isi sisa slot dari kandidat lain agar selalu maks soal selama salah cukup.
  [...tanpaWaktu, ...lambat, ...cepat, ...salah].forEach(tambah);
  return gabung;
}
