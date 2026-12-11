-- 0007_fase2_model_data.sql
-- Fase 2 Slice 1: model data (§4.2–§4.5 brief Fase 2)
-- Dibuat: 11 Des 2026
-- Owner: Andri | Mission control: Muse
--
-- Tabel baru:
--   - catatan_persetujuan (§4.2)
--   - komunitas, anggota_komunitas, pengajuan_komunitas, guru_komunitas (§4.3 revisi)
--   - set_demo (§4.4)
--   - langganan_institusi (§4.5)
--
-- Revisi penting: keanggotaan komunitas melekat ke akun WALI, bukan per anak.
-- Tidak ada kolom harga di tabel mana pun.
-- Migrasi idempotent: aman dijalankan berulang.

-- =====================================================================
-- §4.2 Catatan persetujuan wali–anak
-- =====================================================================
CREATE TABLE IF NOT EXISTS naranusa.catatan_persetujuan (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pemegang TEXT NOT NULL REFERENCES naranusa.akun(username),
    murid TEXT NOT NULL REFERENCES naranusa.akun(username),
    versi_kebijakan TEXT,
    tujuan JSONB,
    disetujui_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    ditarik_pada TIMESTAMPTZ
);

COMMENT ON TABLE naranusa.catatan_persetujuan IS 'Catatan persetujuan wali terhadap kebijakan untuk anak tertentu.';
COMMENT ON COLUMN naranusa.catatan_persetujuan.pemegang IS 'Akun wali/orang tua yang memberikan persetujuan.';
COMMENT ON COLUMN naranusa.catatan_persetujuan.murid IS 'Akun anak yang menjadi subjek persetujuan.';
COMMENT ON COLUMN naranusa.catatan_persetujuan.versi_kebijakan IS 'Versi kebijakan yang disetujui.';
COMMENT ON COLUMN naranusa.catatan_persetujuan.tujuan IS 'Tujuan pemrosesan data (JSONB).';
COMMENT ON COLUMN naranusa.catatan_persetujuan.ditarik_pada IS 'Waktu penarikan persetujuan, null jika masih berlaku.';

-- FK TANPA cascade: alur penghapusan akun anak setelah penarikan persetujuan
-- harus memutuskan retensi catatan ini (lihat catatan slice lain).

CREATE INDEX IF NOT EXISTS idx_catatan_persetujuan_murid ON naranusa.catatan_persetujuan(murid);

-- =====================================================================
-- §4.3 Komunitas (revisi: keanggotaan melekat ke wali)
-- =====================================================================
CREATE TABLE IF NOT EXISTS naranusa.komunitas (
    id TEXT PRIMARY KEY,
    nama TEXT NOT NULL,
    tipe TEXT NOT NULL CHECK (tipe IN ('yayasan', 'sekolah', 'komunitas')),
    kontak TEXT,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE naranusa.komunitas IS 'Komunitas penjamin (yayasan/sekolah/komunitas).';
COMMENT ON COLUMN naranusa.komunitas.id IS 'Slug unik, mis. yayasan-liberkamu.';
COMMENT ON COLUMN naranusa.komunitas.tipe IS 'Jenis komunitas: yayasan, sekolah, atau komunitas.';
COMMENT ON COLUMN naranusa.komunitas.kontak IS 'Informasi kontak komunitas (opsional).';

-- Seed idempotent: Yayasan LiberKamu
INSERT INTO naranusa.komunitas (id, nama, tipe)
VALUES ('yayasan-liberkamu', 'Yayasan LiberKamu', 'yayasan')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS naranusa.anggota_komunitas (
    komunitas_id TEXT NOT NULL REFERENCES naranusa.komunitas(id),
    pemegang TEXT NOT NULL REFERENCES naranusa.akun(username),
    diberikan_oleh TEXT NOT NULL REFERENCES naranusa.akun(username),
    diberikan_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    dicabut_oleh TEXT REFERENCES naranusa.akun(username),
    dicabut_pada TIMESTAMPTZ,
    aktif BOOLEAN NOT NULL DEFAULT true,
    PRIMARY KEY (komunitas_id, pemegang)
);

COMMENT ON TABLE naranusa.anggota_komunitas IS 'Keanggotaan wali dalam komunitas (berlaku untuk semua anaknya).';
COMMENT ON COLUMN naranusa.anggota_komunitas.pemegang IS 'Akun wali anggota komunitas.';

-- =====================================================================
-- §4.3 Komunitas (lanjutan): pengajuan_komunitas
-- =====================================================================
CREATE TABLE IF NOT EXISTS naranusa.pengajuan_komunitas (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pemegang TEXT NOT NULL REFERENCES naranusa.akun(username),
    komunitas_id TEXT NOT NULL REFERENCES naranusa.komunitas(id),
    status TEXT NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu', 'disetujui', 'ditolak', 'dicabut')),
    diajukan_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    diputuskan_oleh TEXT REFERENCES naranusa.akun(username),
    diputuskan_pada TIMESTAMPTZ,
    catatan TEXT
);

COMMENT ON TABLE naranusa.pengajuan_komunitas IS 'Pengajuan wali untuk bergabung ke komunitas, menunggu screening.';
COMMENT ON COLUMN naranusa.pengajuan_komunitas.pemegang IS 'Akun wali yang mengajukan (peran orang_tua).';
COMMENT ON COLUMN naranusa.pengajuan_komunitas.status IS 'Status pengajuan: menunggu, disetujui, ditolak, atau dicabut.';
COMMENT ON COLUMN naranusa.pengajuan_komunitas.catatan IS 'Catatan keputusan atau alasan penolakan/pencabutan.';

CREATE UNIQUE INDEX IF NOT EXISTS idx_pengajuan_komunitas_menunggu
    ON naranusa.pengajuan_komunitas (komunitas_id, pemegang)
    WHERE (status = 'menunggu');

-- =====================================================================
-- §4.3 Komunitas (lanjutan): guru_komunitas
-- =====================================================================
CREATE TABLE IF NOT EXISTS naranusa.guru_komunitas (
    komunitas_id TEXT NOT NULL REFERENCES naranusa.komunitas(id),
    guru TEXT NOT NULL REFERENCES naranusa.akun(username),
    ditautkan_oleh TEXT NOT NULL REFERENCES naranusa.akun(username),
    ditautkan_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    dilepas_pada TIMESTAMPTZ,
    PRIMARY KEY (komunitas_id, guru)
);

COMMENT ON TABLE naranusa.guru_komunitas IS 'Guru relawan yang ditautkan ke komunitas.';
COMMENT ON COLUMN naranusa.guru_komunitas.guru IS 'Akun guru (peran guru).';
COMMENT ON COLUMN naranusa.guru_komunitas.dilepas_pada IS 'Waktu pelepasan tautan, null jika masih aktif.';

-- =====================================================================
-- §4.4 Set demo
-- =====================================================================
CREATE TABLE IF NOT EXISTS naranusa.set_demo (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    jenjang TEXT NOT NULL CHECK (jenjang IN ('K4', 'K6')),
    mode TEXT NOT NULL CHECK (mode IN ('mapel', 'uts', 'uas', 'tka')),
    mapel TEXT,
    snapshot JSONB NOT NULL,
    soal_id_terpilih TEXT,
    urutan INTEGER NOT NULL,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT set_demo_jenjang_mode_mapel_urutan_key UNIQUE NULLS NOT DISTINCT (jenjang, mode, mapel, urutan)
);

COMMENT ON TABLE naranusa.set_demo IS 'Salinan beku satu soal demo per baris. Tabel ini KOSONG saat migrasi (soal demo diisi slice lain). Perubahan bank soal tidak boleh mengubah set demo.';
COMMENT ON COLUMN naranusa.set_demo.snapshot IS 'Salinan lengkap satu soal (teks, pilihan, kunci, penjelasan), bukan referensi ID.';
COMMENT ON COLUMN naranusa.set_demo.soal_id_terpilih IS 'ID soal bank asal untuk audit; sengaja tanpa FK agar set demo tidak berubah bila bank berubah.';

-- =====================================================================
-- §4.5 Langganan institusi
-- =====================================================================
CREATE TABLE IF NOT EXISTS naranusa.langganan_institusi (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    komunitas_id TEXT NOT NULL REFERENCES naranusa.komunitas(id),
    tipe TEXT,
    status TEXT NOT NULL CHECK (status IN ('aktif', 'habis')),
    mulai_pada TIMESTAMPTZ,
    habis_pada TIMESTAMPTZ,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE naranusa.langganan_institusi IS 'Langganan komunitas/institusi. Harga ditentukan di luar versi publik sehingga tidak ada kolom harga pada tabel ini.';
COMMENT ON COLUMN naranusa.langganan_institusi.komunitas_id IS 'FK ke naranusa.komunitas(id); tidak ada tabel institusi.';
COMMENT ON COLUMN naranusa.langganan_institusi.status IS 'Status langganan: aktif atau habis.';
