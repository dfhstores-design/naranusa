-- =====================================================================
-- 0004: Lepas FK question_id -> bank_soal (riwayat_jawaban, tandai_sulit)
-- Diputuskan Andri 10 Des 2026 (Fase 1 slice 2, PR #36).
--
-- Alasan: soal K6 tinggal di bank_soal_kelas6, BUKAN di bank_soal (K4).
-- FK ini membuat INSERT riwayat_jawaban / tandai_sulit untuk soal K6
-- selalu gagal (violates foreign key), sehingga:
--   - rotasi latihan v2 K6 tidak pernah belajar dari riwayat (semua soal
--     selalu dianggap segar), dan
--   - murid K6 tidak bisa menandai soal sulit ("Soal ini susah").
-- Submit K6 sendiri tetap jalan karena INSERT riwayat dibungkus try/catch.
--
-- Setelah dilepas, question_id boleh merujuk ke bank_soal (K4) MAUPUN
-- bank_soal_kelas6 (K6). Integritas question_id dijaga di API (handler
-- latihan hanya menulis id soal yang ada di paket yang baru dibuat),
-- bukan oleh FK. FK lain (username -> akun) TIDAK disentuh.
--
-- Berlaku untuk skema naranusa.*. Untuk staging, terapkan setelah
-- transformasi naranusa. -> naranusa_staging. (seperti 0001-0003).
-- Idempotent: IF EXISTS di kedua sisi.
-- =====================================================================

ALTER TABLE IF EXISTS naranusa.riwayat_jawaban
  DROP CONSTRAINT IF EXISTS riwayat_jawaban_question_id_fkey;

ALTER TABLE IF EXISTS naranusa.tandai_sulit
  DROP CONSTRAINT IF EXISTS tandai_sulit_question_id_fkey;
