-- Migrasi 0009: Fase 2 - Pengaturan
-- Idempotent: aman dijalankan ulang, tanpa DROP.
-- Semua objek memakai kualifier naranusa.

CREATE TABLE IF NOT EXISTS naranusa.pengaturan (
    kunci text PRIMARY KEY,
    nilai jsonb NOT NULL,
    diperbarui_oleh text,
    diperbarui_pada timestamptz NOT NULL DEFAULT now()
);

INSERT INTO naranusa.pengaturan (kunci, nilai) VALUES
    ('switch_custom', 'false'::jsonb),
    ('switch_uts',    'false'::jsonb),
    ('switch_uas',    'false'::jsonb),
    ('switch_tka',    'false'::jsonb)
ON CONFLICT (kunci) DO NOTHING;

COMMENT ON TABLE naranusa.pengaturan IS 'Pengaturan global aplikasi NaraNusa; nilai switch fitur berbayar.';
