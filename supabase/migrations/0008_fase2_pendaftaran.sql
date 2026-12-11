-- 0008_fase2_pendaftaran.sql
-- Fase 2 Slice 2A: pendaftaran wali, verifikasi email, token email, rate limit DB.
-- Idempotent. Tanpa DROP. Tanpa kolom/angka harga.
-- Email disimpan ternormalisasi (trim + lowercase) oleh aplikasi.
-- NULL berarti akun lama pra-publik atau akun anak yang tidak memakai email.

ALTER TABLE naranusa.akun
    ADD COLUMN IF NOT EXISTS email text;

ALTER TABLE naranusa.akun
    ADD COLUMN IF NOT EXISTS email_terverifikasi boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS idx_akun_email_unik
    ON naranusa.akun (email)
    WHERE email IS NOT NULL;

COMMENT ON COLUMN naranusa.akun.email IS
    'Email ternormalisasi trim+lowercase. NULL = akun lama pra-publik atau akun anak tanpa email.';

COMMENT ON COLUMN naranusa.akun.email_terverifikasi IS
    'true bila email wali sudah diverifikasi. Akun lama dengan email NULL tidak terkena aturan verifikasi.';

-- Tambahan Muse (Slice 2A, 11 Des 2026): brief §4.1 tidak menyebut kolom HP,
-- padahal form pendaftaran (§6.1) dan draf Privasi §2 mengumpulkan nomor HP
-- wali (opsional) sebagai kontak cadangan/pemulihan. Tanpa kolom, nomor itu
-- akan dikumpulkan lalu dibuang — jadi kolom ditambahkan di sini (nullable).
ALTER TABLE naranusa.akun
    ADD COLUMN IF NOT EXISTS no_hp text;

COMMENT ON COLUMN naranusa.akun.no_hp IS
    'Nomor HP wali (opsional). Kontak cadangan dan pemulihan akun. NULL bila wali tidak mengisinya.';

CREATE TABLE IF NOT EXISTS naranusa.token_email (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username       text NOT NULL REFERENCES naranusa.akun (username),
    email          text NOT NULL,
    tujuan         text NOT NULL CHECK (tujuan IN ('verifikasi', 'reset_password')),
    token_hash     text NOT NULL,
    berlaku_sampai timestamptz NOT NULL,
    dipakai_pada   timestamptz,
    dibuat_pada    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_token_email_hash
    ON naranusa.token_email (token_hash);

CREATE INDEX IF NOT EXISTS idx_token_email_username_tujuan
    ON naranusa.token_email (username, tujuan, dipakai_pada);

COMMENT ON TABLE naranusa.token_email IS
    'Token sekali pakai untuk verifikasi email dan reset password. token_hash = hashToken(token); plaintext TIDAK disimpan.';

COMMENT ON COLUMN naranusa.token_email.token_hash IS
    'Hash token dari helper hashToken. Jangan pernah menyimpan token plaintext.';

COMMENT ON COLUMN naranusa.token_email.dipakai_pada IS
    'Diisi saat token dipakai atau diinvalidasi oleh token baru. Token valid hanya bila NULL dan berlaku_sampai > now().';

CREATE TABLE IF NOT EXISTS naranusa.permintaan_verifikasi_manual (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username        text,
    email           text NOT NULL,
    pesan           text,
    status          text NOT NULL DEFAULT 'menunggu'
                    CHECK (status IN ('menunggu', 'disetujui', 'ditolak')),
    dibuat_pada     timestamptz NOT NULL DEFAULT now(),
    diputuskan_oleh text,
    diputuskan_pada timestamptz
);

CREATE INDEX IF NOT EXISTS idx_permintaan_verifikasi_status
    ON naranusa.permintaan_verifikasi_manual (status, dibuat_pada);

COMMENT ON TABLE naranusa.permintaan_verifikasi_manual IS
    'Permintaan bantuan verifikasi manual. Keputusan disetujui/ditolak dilakukan di layar admin pada slice lain.';

CREATE TABLE IF NOT EXISTS naranusa.batas_laju (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kunci      text NOT NULL,
    aksi       text NOT NULL,
    dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_batas_laju_kunci_aksi_waktu
    ON naranusa.batas_laju (kunci, aksi, dibuat_pada);

COMMENT ON TABLE naranusa.batas_laju IS
    'Rate limit serverless berbasis DB. kunci = IP, email:<email>, atau username:<username>.';
