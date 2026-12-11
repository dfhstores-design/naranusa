-- ============================================================================
-- 0006_latihan_mode_kelas6_pk.sql — Perbaiki PK latihan_mode_kelas6
-- ============================================================================
-- Ditemukan saat cutover 11 Des 2026: impor gagal dengan duplicate key
-- (mapel, mode)=(mtk, uts-ganjil).
--
-- Migrasi 0003 mengasumsikan satu baris per (mapel, mode) ("satu baris =
-- satu mode ... dengan daftar bab + sumber bukunya"), tetapi Sheet
-- Latihan_Mode K6 punya BEBERAPA sumber buku per (mapel, mode), contoh:
--   mtk / uts-ganjil -> gakko-vol1 DAN dicky (bab_daftar berbeda)
--   mtk / uas-ganjil -> gakko-vol1 DAN dicky
-- Handler latihan-k6.ts (latihanBacaMode_) juga membaca SATU baris per
-- sumber buku (mengembalikan sumberId + mode + bab), jadi model data yang
-- benar adalah satu baris per (mapel, sumber_id, mode).
--
-- Perbaikan: PK menjadi (mapel, sumber_id, mode). Tabel di produksi masih
-- kosong saat perbaikan ini (impor gagal sebelum INSERT), jadi ALTER aman.
-- ============================================================================

ALTER TABLE naranusa.latihan_mode_kelas6
  DROP CONSTRAINT latihan_mode_kelas6_pkey,
  ADD PRIMARY KEY (mapel, sumber_id, mode);
