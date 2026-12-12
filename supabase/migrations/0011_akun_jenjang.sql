-- Slice 5: kunci jenjang anak (12 Des 2026).
-- Jenjang pilihan wali saat membuat akun anak disimpan di akun;
-- anak hanya membuka jenjang itu. NULL = tidak dikunci (akun lama).
ALTER TABLE naranusa.akun
  ADD COLUMN IF NOT EXISTS jenjang text
  CHECK (jenjang IS NULL OR jenjang IN ('K1', 'K2', 'K3', 'K4', 'K5', 'K6'));

-- Kontrol penuh pemilik: daftar jenjang yang dibuka untuk akun ini
-- (1, 2, atau semua). NULL = mengikuti jenjang utama di atas.
ALTER TABLE naranusa.akun
  ADD COLUMN IF NOT EXISTS jenjang_terbuka text[];
