-- ============================================================================
-- DRAFT — NaraNusa Fase 0: Skema Langganan & Flag Premium Manual
-- STATUS: BELUM DIEKSEKUSI. Desain di atas kertas. Jangan jalankan ke DB live
--         sebelum direview dan disetujui pemilik aplikasi.
-- Sifat  : idempotent (CREATE TABLE IF NOT EXISTS), tanpa DROP.
-- Skema  : naranusa (tabel akun sudah ada: username PRIMARY KEY, peran, dst.)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Tabel 1: naranusa.langganan
-- Satu baris per user per aplikasi. Menyimpan status langganan berbayar
-- (Rp50.000 / 30 hari) atau status gratis bawaan.
-- DRAFT — BELUM DIEKSEKUSI.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.langganan (
    username        text        NOT NULL REFERENCES naranusa.akun (username),
    app             text        NOT NULL DEFAULT 'naranusa',  -- Fase 0: hanya 'naranusa'
    status          text        NOT NULL DEFAULT 'gratis'
                                CHECK (status IN ('aktif', 'habis', 'gratis')),
    mulai_pada      timestamptz NULL,       -- kapan masa aktif 30 hari dimulai
    habis_pada      timestamptz NULL,       -- kapan masa aktif 30 hari berakhir
    -- Catatan: habis_pada HANYA untuk langganan berbayar 30 hari.
    -- Akses manual admin TIDAK boleh memakai kolom ini (lihat tabel 2).
    sumber          text        NOT NULL DEFAULT 'bayar'
                                CHECK (sumber IN ('bayar', 'manual_admin')),
    -- Catatan: 'manual_admin' di sini hanya menandai baris yang dibuat admin
    -- sebagai pencatatan/audit; sumber kebenaran akses manual tetap di
    -- naranusa.akses_premium_manual agar tidak ikut terkunci otomatis.
    dibuat_pada     timestamptz NOT NULL DEFAULT now(),
    diperbarui_pada timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (username, app)
);

COMMENT ON TABLE  naranusa.langganan IS 'DRAFT - BELUM DIEKSEKUSI. Langganan berbayar per user per aplikasi.';
COMMENT ON COLUMN naranusa.langganan.habis_pada IS 'DRAFT. Khusus langganan berbayar 30 hari. Jangan dipakai untuk akses manual admin.';

-- ----------------------------------------------------------------------------
-- Tabel 2: naranusa.akses_premium_manual
-- Flag manual terpisah untuk membuka fitur premium user tertentu oleh admin.
-- TIDAK ikut terkunci otomatis saat tanggal habis; berlaku sampai dicabut
-- (berlaku_sampai NULL = tanpa batas) atau sampai tanggal yang diisi admin.
-- DRAFT — BELUM DIEKSEKUSI.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.akses_premium_manual (
    username         text        NOT NULL REFERENCES naranusa.akun (username),
    app              text        NOT NULL DEFAULT 'naranusa',  -- Fase 0: hanya 'naranusa'
    dibuka_oleh      text        NOT NULL REFERENCES naranusa.akun (username), -- admin pembuka
    alasan           text        NULL,
    berlaku_sampai   timestamptz NULL,      -- NULL = tanpa batas sampai dicabut
    aktif            boolean     NOT NULL DEFAULT true,
    dicabut_pada     timestamptz NULL,
    dibuat_pada      timestamptz NOT NULL DEFAULT now(),
    diperbarui_pada  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (username, app)
);

COMMENT ON TABLE  naranusa.akses_premium_manual IS 'DRAFT - BELUM DIEKSEKUSI. Flag manual admin, terpisah dari langganan 30 hari.';
COMMENT ON COLUMN naranusa.akses_premium_manual.berlaku_sampai IS 'DRAFT. NULL = tanpa batas sampai dicabut.';

-- ----------------------------------------------------------------------------
-- Konfigurasi harga (BUKAN harga di-hardcode di skema).
-- Harga Rp50.000 / 30 hari adalah satu contoh nilai konfigurasi, bukan
-- satu-satunya harga yang mungkin. Implementasi tabel/penyimpanan konfigurasi
-- berada di luar cakupan DDL ini (perlu keputusan pemilik aplikasi).
-- ----------------------------------------------------------------------------

-- ============================================================================
-- ATURAN CEK PREMIUM (untuk API nanti; dicek di server/API, BUKAN di frontend)
--
-- premium(username, app) =
--     (langganan.status = 'aktif' DAN langganan.habis_pada > now())
--     ATAU
--     (akses_premium_manual.aktif = true
--        DAN (berlaku_sampai IS NULL OR berlaku_sampai > now())
--        DAN dicabut_pada IS NULL)
--
-- Langganan berbayar yang lewat habis_pada otomatis terkunci (fitur abu-abu);
-- akses manual tidak terkunci otomatis dan hanya berakhir bila dicabut admin
-- atau lewat berlaku_sampai yang diisi admin.
-- Riwayat dan progres anak TIDAK dihapus/dikunci oleh aturan ini.
-- ============================================================================
