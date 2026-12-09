-- =====================================================================
-- FILE     : 0001_naranusa_fase0_draft.sql
-- TUJUAN   : Draf skema naranusa.* untuk migrasi NaraNusa ke Supabase
--            (Fase 0: audit & fondasi, READ-ONLY). Menyiapkan tabel,
--            PK, FK, indeks, constraint. BELUM berisi API/RLS.
-- TANGGAL  : 9 Desember 2026
-- STATUS   : DRAFT FASE 0 — BELUM DIEKSEKUSI, BELUM DI-DEPLOY.
-- CATATAN  : Idempotent. Tidak ada DROP. Boleh dijalankan berulang.
--            Target: Postgres 17 (Supabase proyek dfhstores-sg).
-- =====================================================================
--
-- >>> PERINGATAN KEAMANAN (WAJIB DIBACA OLEH TIM API, FASE 1+) <<<
--   Kolom bank_soal.answer_index, bank_soal.answer_text, dan
--   bank_soal.explanation TIDAK PERNAH boleh dikirim ke frontend
--   sebelum jawaban siswa disubmit.
--   Query API untuk daftar soal / latihan HARUS mengecualikan kolom
--   tersebut (mis. SELECT ... tanpa answer_index/answer_text/
--   explanation, atau lewat VIEW yang membuang kolom itu).
--   Fase 0 HANYA menyiapkan kolomnya — bukan API-nya.
-- =====================================================================

CREATE SCHEMA IF NOT EXISTS naranusa;

-- ---------------------------------------------------------------------
-- 1. akun
-- Sumber: tab "Akun" (16 baris)
--   username | peran | password_hash | salt | gagal_beruntun |
--   terkunci_sampai | dibuat_oleh | dibuat_pada | nama_tampilan | karakter
-- Tambahan: hash_ver (penanda versi hash; tidak ada di sheet, lihat catatan).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.akun (
    username          text PRIMARY KEY,
    peran             text NOT NULL
                      CHECK (peran IN ('murid', 'orang_tua', 'guru', 'pemilik_admin')),
    password_hash     text NOT NULL,            -- bcrypt ($2...) ATAU hex legacy SHA-256
    salt              text NOT NULL DEFAULT '', -- kosong untuk bcrypt
    hash_ver          text,                     -- penanda versi: 'legacy-sha256' | 'bcrypt-10'
    gagal_beruntun    integer NOT NULL DEFAULT 0,
    terkunci_sampai   timestamptz,
    dibuat_oleh       text,
    dibuat_pada       timestamptz NOT NULL DEFAULT now(),
    nama_tampilan     text,
    karakter          text
);

-- ---------------------------------------------------------------------
-- 2. bank_soal
-- Sumber: tab "Bank_Soal" (3275 baris; 1185 multiple-choice, 2090 isian)
--   id | subjectId | topicId | type | stem | choices | answerIndex |
--   explanation | sourceIds | sourceLocator | cp_ref | atp_goal_id |
--   difficulty | created_by_role | ai_metadata | reviewStatus |
--   learnerAvailability | version | cluster | answerText | alternatives
-- >>> answer_index / answer_text / explanation: JANGAN kirim ke frontend
--     sebelum submit (lihat PERINGATAN di header).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.bank_soal (
    id                    text PRIMARY KEY,
    subject_id            text NOT NULL,                -- sheet: subjectId
    topic_id              text NOT NULL,                -- sheet: topicId
    type                  text NOT NULL,                -- 'multiple-choice' | 'isian'
    stem                  text NOT NULL,
    choices               jsonb,                        -- array pilihan; NULL untuk isian
    answer_index          integer,                      -- JANGAN kirim ke frontend
    explanation           text,                         -- JANGAN kirim ke frontend
    source_ids            jsonb,                        -- bentuk asli di sheet belum dipastikan
    source_locator        text,
    cp_ref                text,
    atp_goal_id           text,
    difficulty            text,
    created_by_role       text,
    ai_metadata           jsonb,
    review_status         text,                         -- sheet: reviewStatus
    learner_availability  text,                         -- sheet: learnerAvailability
    version               integer,
    cluster               text,
    answer_text           text,                         -- JANGAN kirim ke frontend
    alternatives          jsonb                         -- bentuk asli (array?) belum dipastikan
);

-- ---------------------------------------------------------------------
-- 3. riwayat_jawaban
-- Sumber: tab "Riwayat_Jawaban" (219 baris)
--   username | questionId | topicId | benar | dijawab_pada
-- Tidak ada kolom id di sheet -> surrogate bigint identity sebagai PK.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.riwayat_jawaban (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username      text NOT NULL
                  REFERENCES naranusa.akun (username),
    question_id   text NOT NULL
                  REFERENCES naranusa.bank_soal (id),
    topic_id      text NOT NULL,
    benar         boolean,
    dijawab_pada  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 4. progres
-- Sumber: tab "Progres" (29 baris)
--   username | topicId | percobaan | benar | terakhir_pada
-- PK komposit (username, topic_id) — satu baris progres per topik per murid.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.progres (
    username       text NOT NULL
                   REFERENCES naranusa.akun (username),
    topic_id       text NOT NULL,
    percobaan      integer NOT NULL DEFAULT 0,
    benar          integer NOT NULL DEFAULT 0,
    terakhir_pada  timestamptz,
    PRIMARY KEY (username, topic_id)
);

-- ---------------------------------------------------------------------
-- 5. sesi
-- Sumber: tab "Sesi" (22 baris)
--   token | username | berlaku_sampai | dibuat_pada
-- TTL 12 jam; reset password mematikan semua sesi (logika aplikasi, bukan FK).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.sesi (
    token           text PRIMARY KEY,
    username        text NOT NULL
                    REFERENCES naranusa.akun (username),
    berlaku_sampai  timestamptz NOT NULL,
    dibuat_pada     timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 6. wali_murid
-- Sumber: tab "Wali_Murid" (5 baris)
--   pemegang | murid | peran_pemegang | dibuat_oleh | dibuat_pada
-- PK komposit (pemegang, murid).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.wali_murid (
    pemegang       text NOT NULL
                   REFERENCES naranusa.akun (username),
    murid          text NOT NULL
                   REFERENCES naranusa.akun (username),
    peran_pemegang text,
    dibuat_oleh    text,
    dibuat_pada    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (pemegang, murid)
);

-- ---------------------------------------------------------------------
-- 7. tandai_sulit
-- Sumber: tab "Tandai_Sulit" (1 baris)
--   murid | questionId | topicId | ditandai_pada
-- PK komposit (murid, question_id).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.tandai_sulit (
    murid          text NOT NULL
                   REFERENCES naranusa.akun (username),
    question_id    text NOT NULL
                   REFERENCES naranusa.bank_soal (id),
    topic_id       text NOT NULL,
    ditandai_pada  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (murid, question_id)
);

-- ---------------------------------------------------------------------
-- 8. audit
-- Sumber: tab "Audit" (278 baris) : waktu | pelaku | aksi | rincian
-- Tidak ada id -> surrogate bigint identity.
-- pelaku sengaja TIDAK di-FK (audit log harus tetap valid walau akun dihapus).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.audit (
    id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    waktu   timestamptz NOT NULL DEFAULT now(),
    pelaku  text,
    aksi    text,
    rincian jsonb
);

-- ---------------------------------------------------------------------
-- 9. tinjauan
-- Sumber: tab "Tinjauan" (5 baris)
--   topicId | status | peninjau | tanggal | catatan
-- Tidak ada id -> surrogate bigint identity.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.tinjauan (
    id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    topic_id  text NOT NULL,
    status    text,
    peninjau  text,
    tanggal   timestamptz,
    catatan   text
);

-- ---------------------------------------------------------------------
-- 10. indeks_sumber
-- Sumber: tab "Indeks_Sumber" (23 baris)
--   id | judul | penerbit | tahun | url | evidence | catatan
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.indeks_sumber (
    id        text PRIMARY KEY,
    judul     text,
    penerbit  text,
    tahun     integer,
    url       text,
    evidence  text,
    catatan   text
);

-- ---------------------------------------------------------------------
-- 11. latihan_mode
-- Sumber: tab "Latihan_Mode" (36 baris)
--   mapel | mode | topik_id_daftar
-- PK komposit (mapel, mode).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS naranusa.latihan_mode (
    mapel            text NOT NULL,
    mode             text NOT NULL,
    topik_id_daftar  jsonb,
    PRIMARY KEY (mapel, mode)
);

-- =====================================================================
-- INDEKS
-- =====================================================================

-- bank_soal: query per topicId dan per mapel/subjectId
CREATE INDEX IF NOT EXISTS idx_bank_soal_topic_id
    ON naranusa.bank_soal (topic_id);
CREATE INDEX IF NOT EXISTS idx_bank_soal_subject_id
    ON naranusa.bank_soal (subject_id);

-- riwayat_jawaban: per username, per murid (username), per soal
CREATE INDEX IF NOT EXISTS idx_riwayat_jawaban_username
    ON naranusa.riwayat_jawaban (username);
CREATE INDEX IF NOT EXISTS idx_riwayat_jawaban_question_id
    ON naranusa.riwayat_jawaban (question_id);

-- sesi: cari sesi per username
CREATE INDEX IF NOT EXISTS idx_sesi_username
    ON naranusa.sesi (username);

-- wali_murid: cari wali per murid (dan PK sudah cover pemegang)
CREATE INDEX IF NOT EXISTS idx_wali_murid_murid
    ON naranusa.wali_murid (murid);

-- tandai_sulit: per murid (PK sudah cover murid,question_id)
CREATE INDEX IF NOT EXISTS idx_tandai_sulit_murid
    ON naranusa.tandai_sulit (murid);

-- tinjauan: filter status
CREATE INDEX IF NOT EXISTS idx_tinjauan_status
    ON naranusa.tinjauan (status);

-- =====================================================================
-- CATATAN DESAIN (ringkas)
-- =====================================================================
-- Tabel & PK/FK:
--   akun           PK username; CHECK peran (4 nilai). salt default ''.
--                  hash_ver = penanda versi hash (bcrypt vs legacy-sha256).
--   bank_soal      PK id; answer_index/answer_text/explanation = SENSITIF.
--   riwayat_jawaban PK id(identity); FK username->akun, question_id->bank_soal.
--   progres        PK (username, topic_id); FK username->akun.
--   sesi           PK token; FK username->akun.
--   wali_murid     PK (pemegang, murid); FK keduanya ->akun.
--   tandai_sulit   PK (murid, question_id); FK murid->akun, question_id->bank_soal.
--   audit          PK id(identity); pelaku SENGAJA tanpa FK (audit log tahan hapus akun).
--   tinjauan       PK id(identity); topic_id text (tanpa FK: topic bukan tabel di Fase 0).
--   indeks_sumber  PK id.
--   latihan_mode   PK (mapel, mode); topik_id_daftar jsonb.
-- Indeks: topic_id & subject_id (bank_soal); username (riwayat, sesi);
--   murid (wali_murid, tandai_sulit); question_id (riwayat); status (tinjauan).
--
-- Keraguan yang diputuskan (alasan):
--   - topicId/topic_id: TEXT tanpa FK, karena daftar topik tidak ada sebagai
--     tabel di sheet; FK akan menebak struktur yang belum terverifikasi.
--   - source_ids & alternatives: disimpan jsonb (bentuk asli di sheet berupa
--     string/list belum pasti); tidak dinormalisasi di Fase 0.
--   - rincian (audit): jsonb atau teks? Dipilih jsonb agar terstruktur; jika
--     data asli string bebas, importer bisa cast. Tidak menebak skema JSON.
--   - hash_ver/isian default: kolom hash_ver DITAMBAH (tidak ada di sheet)
--     untuk menegaskan "penanda versi hash" sesuai spesifikasi.
--   - Kolom tipe: tahun -> integer; percobaan/benar(progres) -> integer;
--     versi soal -> integer; benar(riwayat) -> boolean.
--
-- SENGAJA TIDAK dibuat di Fase 0 (dijadwalkan Fase 1+):
--   - Supabase Auth, Realtime, Edge Functions, Storage.
--   - RLS / policy (direncanakan disiapkan di Fase 1).
--   - VIEW pembungkus yang membuang kolom sensitif, fungsi API,
--     dan grant/role — hanya kolom & struktur.
--   - Migrasi data (INSERT) — file ini DDL saja, belum dieksekusi.
-- =====================================================================
