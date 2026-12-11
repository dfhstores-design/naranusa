-- Migrasi 0010: Fase 2 — Pembayaran
-- Mencatat notifikasi pembayaran masuk dari agregator pembayaran agar bisa
-- diproses manual lewat layar admin NaraNusa. Idempotent, tanpa DROP,
-- tanpa angka harga.

CREATE TABLE IF NOT EXISTS naranusa.pembayaran (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_id text UNIQUE,
  message_id text,
  event text NOT NULL,
  email_pembeli text,
  nama_pembeli text,
  produk text,
  jumlah_bayar numeric,
  jumlah_terima numeric,
  utm_content text,
  status text NOT NULL DEFAULT 'baru' CHECK (status IN ('baru', 'diproses', 'diabaikan')),
  username_murid text,
  jenjang text,
  diproses_oleh text,
  diproses_pada timestamptz,
  payload jsonb,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE naranusa.langganan ADD COLUMN IF NOT EXISTS pengingat_h3_pada timestamptz;

INSERT INTO naranusa.pengaturan (kunci, nilai)
VALUES
  ('harga_standar_30', 'null'::jsonb),
  ('harga_standar_90', 'null'::jsonb),
  ('harga_k6tka_30', 'null'::jsonb),
  ('harga_k6tka_90', 'null'::jsonb),
  ('tautan_bayar', 'null'::jsonb)
ON CONFLICT (kunci) DO NOTHING;

COMMENT ON TABLE naranusa.pembayaran IS 'Catatan notifikasi pembayaran masuk NaraNusa untuk diproses manual lewat layar admin.';
