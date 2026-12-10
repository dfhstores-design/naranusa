-- =============================================================================
-- 0005_langganan_per_jenjang.sql
-- Migrasi model langganan flat (username + app) menjadi per jenjang.
--
-- Keputusan model:
--   - Satu baris = satu anak x satu jenjang.
--   - Jenjang: K1, K2, K3, K4, K5, K6.
--   - TKA adalah flag pada baris K6, bukan jenjang sendiri.
--   - status dihitung oleh kode (premium.ts), bukan oleh trigger/cron.
--     Kolom status hanyalah cache agar mudah dilihat/di-debug.
--
-- Backfill lama:
--   - Staging saat ini kosong, jadi ini hanya pengaman.
--   - Baris flat lama mewakili seluruh aplikasi. Aplikasi baru hanya mempunyai
--     konten K4 dan K6, sehingga baris lama disalin setia menjadi:
--       (username, 'K4') dan (username, 'K6')
--   - mulai_pada/habis_pada/sumber/status disalin apa adanya.
--   - Nilai status lama 'gratis' tidak ada di enum baru; bila ada, dinormalisasi
--     menjadi 'habis' karena kode akan menghitung ulang status sebenarnya dari
--     tanggal.
--   - trial_used = false untuk semua hasil backfill.
--   - aturan yang sama diberlakukan untuk akses_premium_manual.
-- =============================================================================

-- =============================================================================
-- 1. Tambah kolom baru di langganan
-- =============================================================================
ALTER TABLE naranusa.langganan
    ADD COLUMN IF NOT EXISTS jenjang text;

ALTER TABLE naranusa.langganan
    ADD COLUMN IF NOT EXISTS tka boolean NOT NULL DEFAULT false;

ALTER TABLE naranusa.langganan
    ADD COLUMN IF NOT EXISTS trial_used boolean NOT NULL DEFAULT false;

ALTER TABLE naranusa.langganan
    ADD COLUMN IF NOT EXISTS trial_mulai timestamptz NULL;

ALTER TABLE naranusa.langganan
    ADD COLUMN IF NOT EXISTS trial_habis timestamptz NULL;

ALTER TABLE naranusa.langganan
    ADD COLUMN IF NOT EXISTS diaktivasi_oleh text NULL REFERENCES naranusa.akun (username);

ALTER TABLE naranusa.langganan
    ADD COLUMN IF NOT EXISTS diaktivasi_pada timestamptz NULL;

-- Status lama punya default 'gratis' yang sudah tidak valid di model baru.
ALTER TABLE naranusa.langganan
    ALTER COLUMN status DROP DEFAULT;

-- =============================================================================
-- 2. Backfill baris flat lama menjadi K4 dan K6
-- =============================================================================
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'naranusa'
          AND table_name = 'langganan'
          AND column_name = 'app'
    ) THEN
        -- Buat baris K6 dari baris flat lama.
        INSERT INTO naranusa.langganan (
            username,
            jenjang,
            status,
            mulai_pada,
            habis_pada,
            sumber,
            dibuat_pada,
            diperbarui_pada
        )
        SELECT
            s.username,
            'K6',
            CASE WHEN s.status = 'gratis' THEN 'habis' ELSE s.status END,
            s.mulai_pada,
            s.habis_pada,
            s.sumber,
            s.dibuat_pada,
            now()
        FROM naranusa.langganan AS s
        WHERE s.jenjang IS NULL
          AND s.app = 'naranusa'
          AND NOT EXISTS (
              SELECT 1
              FROM naranusa.langganan AS x
              WHERE x.username = s.username
                AND x.jenjang = 'K6'
          );

        -- Baris lama yang tersisa dianggap K4.
        UPDATE naranusa.langganan AS s
        SET jenjang = 'K4',
            status = CASE WHEN s.status = 'gratis' THEN 'habis' ELSE s.status END
        WHERE s.jenjang IS NULL
          AND s.app = 'naranusa';
    END IF;
END $$;

-- =============================================================================
-- 3. Tukar primary key dan buang kolom app
-- =============================================================================
DO $$
DECLARE
    con_name text;
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'naranusa'
          AND table_name = 'langganan'
          AND column_name = 'app'
    ) THEN
        SELECT c.conname INTO con_name
        FROM pg_constraint AS c
        JOIN pg_class AS t ON t.oid = c.conrelid
        JOIN pg_namespace AS n ON n.oid = t.relnamespace
        WHERE n.nspname = 'naranusa'
          AND t.relname = 'langganan'
          AND c.contype = 'p';

        IF con_name IS NOT NULL THEN
            EXECUTE format('ALTER TABLE naranusa.langganan DROP CONSTRAINT %I', con_name);
        END IF;
    END IF;
END $$;

ALTER TABLE naranusa.langganan
    DROP COLUMN IF EXISTS app;

ALTER TABLE naranusa.langganan
    ALTER COLUMN jenjang SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'langganan_pkey'
          AND conrelid = 'naranusa.langganan'::regclass
    ) THEN
        ALTER TABLE naranusa.langganan
            ADD PRIMARY KEY (username, jenjang);
    END IF;
END $$;

-- =============================================================================
-- 4. Perbarui CHECK status dan sumber
-- =============================================================================
-- CHECK constraint tidak punya conkey (NULL), jadi DROP dicari per nama, bukan per kolom.
ALTER TABLE naranusa.langganan DROP CONSTRAINT IF EXISTS langganan_status_check;

ALTER TABLE naranusa.langganan DROP CONSTRAINT IF EXISTS langganan_sumber_check;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'langganan_status_check'
    ) THEN
        ALTER TABLE naranusa.langganan
            ADD CONSTRAINT langganan_status_check
            CHECK (status IN ('trial', 'aktif', 'tenggang', 'habis'));
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'langganan_sumber_check'
    ) THEN
        ALTER TABLE naranusa.langganan
            ADD CONSTRAINT langganan_sumber_check
            CHECK (sumber IN ('bayar', 'trial', 'manual_admin', 'komunitas', 'pilot'));
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'langganan_jenjang_check'
    ) THEN
        ALTER TABLE naranusa.langganan
            ADD CONSTRAINT langganan_jenjang_check
            CHECK (jenjang IN ('K1', 'K2', 'K3', 'K4', 'K5', 'K6'));
    END IF;
END $$;

-- =============================================================================
-- 5. akses_premium_manual: tambah jenjang + tka dan PK per jenjang
-- =============================================================================
ALTER TABLE naranusa.akses_premium_manual
    ADD COLUMN IF NOT EXISTS jenjang text;

ALTER TABLE naranusa.akses_premium_manual
    ADD COLUMN IF NOT EXISTS tka boolean NOT NULL DEFAULT false;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'naranusa'
          AND table_name = 'akses_premium_manual'
          AND column_name = 'app'
    ) THEN
        INSERT INTO naranusa.akses_premium_manual (
            username,
            jenjang,
            tka,
            dibuka_oleh,
            alasan,
            berlaku_sampai,
            aktif,
            dicabut_pada,
            dibuat_pada,
            diperbarui_pada
        )
        SELECT
            s.username,
            'K6',
            false,
            s.dibuka_oleh,
            s.alasan,
            s.berlaku_sampai,
            s.aktif,
            s.dicabut_pada,
            s.dibuat_pada,
            now()
        FROM naranusa.akses_premium_manual AS s
        WHERE s.jenjang IS NULL
          AND s.app = 'naranusa'
          AND NOT EXISTS (
              SELECT 1
              FROM naranusa.akses_premium_manual AS x
              WHERE x.username = s.username
                AND x.jenjang = 'K6'
          );

        UPDATE naranusa.akses_premium_manual AS s
        SET jenjang = 'K4'
        WHERE s.jenjang IS NULL
          AND s.app = 'naranusa';
    END IF;
END $$;

DO $$
DECLARE
    con_name text;
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'naranusa'
          AND table_name = 'akses_premium_manual'
          AND column_name = 'app'
    ) THEN
        SELECT c.conname INTO con_name
        FROM pg_constraint AS c
        JOIN pg_class AS t ON t.oid = c.conrelid
        JOIN pg_namespace AS n ON n.oid = t.relnamespace
        WHERE n.nspname = 'naranusa'
          AND t.relname = 'akses_premium_manual'
          AND c.contype = 'p';

        IF con_name IS NOT NULL THEN
            EXECUTE format('ALTER TABLE naranusa.akses_premium_manual DROP CONSTRAINT %I', con_name);
        END IF;
    END IF;
END $$;

ALTER TABLE naranusa.akses_premium_manual
    DROP COLUMN IF EXISTS app;

ALTER TABLE naranusa.akses_premium_manual
    ALTER COLUMN jenjang SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'akses_premium_manual_pkey'
          AND conrelid = 'naranusa.akses_premium_manual'::regclass
    ) THEN
        ALTER TABLE naranusa.akses_premium_manual
            ADD PRIMARY KEY (username, jenjang);
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'akses_premium_manual_jenjang_check'
    ) THEN
        ALTER TABLE naranusa.akses_premium_manual
            ADD CONSTRAINT akses_premium_manual_jenjang_check
            CHECK (jenjang IN ('K1', 'K2', 'K3', 'K4', 'K5', 'K6'));
    END IF;
END $$;

-- =============================================================================
-- 6. Dokumentasi kolom
-- =============================================================================
COMMENT ON TABLE naranusa.langganan IS
    'Langganan per anak per jenjang. Satu baris = satu username x satu jenjang.';

COMMENT ON COLUMN naranusa.langganan.jenjang IS
    'Jenjang K1–K6. Primary key bersama username.';
COMMENT ON COLUMN naranusa.langganan.status IS
    'Cache status: trial / aktif / tenggang / habis. Status asli dihitung ulang oleh premium.ts dari tanggal.';
COMMENT ON COLUMN naranusa.langganan.tka IS
    'Flag tambahan TKA. Hanya bermakna bila jenjang = K6.';
COMMENT ON COLUMN naranusa.langganan.trial_used IS
    'Apakah trial 7 hari sudah pernah dipakai. Satu kali per anak per jenjang.';
COMMENT ON COLUMN naranusa.langganan.trial_mulai IS
    'Waktu mulai trial. Dipicu saat anak pertama kali membuka fitur berbayar.';
COMMENT ON COLUMN naranusa.langganan.trial_habis IS
    'Waktu habis trial.';
COMMENT ON COLUMN naranusa.langganan.sumber IS
    'Sumber langganan: bayar / trial / manual_admin / komunitas / pilot. Nilai brief manual-premium disimpan sebagai manual_admin agar kompatibel dengan nilai lama 0002.';
COMMENT ON COLUMN naranusa.langganan.diaktivasi_oleh IS
    'Admin yang mengaktivasi langganan berbayar.';
COMMENT ON COLUMN naranusa.langganan.diaktivasi_pada IS
    'Waktu aktivasi langganan berbayar.';

COMMENT ON TABLE naranusa.akses_premium_manual IS
    'Flag premium manual per anak per jenjang, dengan audit pencabutan.';
COMMENT ON COLUMN naranusa.akses_premium_manual.jenjang IS
    'Jenjang K1–K6 untuk flag manual.';
COMMENT ON COLUMN naranusa.akses_premium_manual.tka IS
    'Flag premium manual TKA. Hanya bermakna bila jenjang = K6.';
