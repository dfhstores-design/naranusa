-- Bank soal Kelas 6 (Sheet Bank_Soal_Kelas6). Satu baris = satu soal.
CREATE TABLE IF NOT EXISTS naranusa.bank_soal_kelas6 (
    id text PRIMARY KEY, mapel text NOT NULL, -- 'mtk' | 'bi'
    mode text NOT NULL, -- 'latihan' | 'tka'
    status text NOT NULL, -- 'draf' | 'lolos' (produksi: hanya 'lolos' yang dipakai)
    bab text NOT NULL, subbab text NOT NULL, sumber text NOT NULL,
    tipe_soal text NOT NULL, -- 'pg' | 'mcma' | 'kategori' | 'isian'
    stimulus_id text NOT NULL DEFAULT '',
    pertanyaan text NOT NULL, indikator_tka text NOT NULL DEFAULT '',
    level text NOT NULL DEFAULT '', kunci text NOT NULL DEFAULT '',
    pembahasan text NOT NULL DEFAULT '', alternatif text NOT NULL DEFAULT '',
    opsi_a text NOT NULL DEFAULT '', opsi_b text NOT NULL DEFAULT '',
    opsi_c text NOT NULL DEFAULT '', opsi_d text NOT NULL DEFAULT '',
    paket text NOT NULL DEFAULT '1'
);
CREATE INDEX IF NOT EXISTS idx_bank_k6_mapel_mode_status
    ON naranusa.bank_soal_kelas6 (mapel, mode, status);
CREATE INDEX IF NOT EXISTS idx_bank_k6_bab_subbab
    ON naranusa.bank_soal_kelas6 (bab, subbab);

-- Daftar isi Kelas 6 (Sheet Daftar_Isi): urutan bab + subbab per mapel.
CREATE TABLE IF NOT EXISTS naranusa.daftar_isi_kelas6 (
    mapel text NOT NULL, bab text NOT NULL, subbab text NOT NULL,
    urutan integer NOT NULL DEFAULT 0,
    PRIMARY KEY (mapel, bab, subbab)
);

-- Mode latihan Kelas 6 (Sheet Latihan_Mode di spreadsheet Kelas 6):
-- satu baris = satu mode (uts-ganjil/uas-ganjil/uts-genap/uas-genap) dengan
-- daftar bab + sumber bukunya.
CREATE TABLE IF NOT EXISTS naranusa.latihan_mode_kelas6 (
    mapel text NOT NULL, mode text NOT NULL, sumber_id text NOT NULL DEFAULT '',
    bab_daftar jsonb NOT NULL DEFAULT '[]'::jsonb, -- array judul bab (string[])
    PRIMARY KEY (mapel, mode)
);

-- Stimulus Kelas 6 (Sheet Stimulus): teks bacaan untuk soal BI.
CREATE TABLE IF NOT EXISTS naranusa.stimulus_kelas6 (
    stimulus_id text PRIMARY KEY, jenis text NOT NULL DEFAULT '',
    isi text NOT NULL DEFAULT ''
);

-- Attempt / percobaan (Sheet TKA_Attempt). DIPAKAI BERSAMA oleh latihan K6
-- (jenis='latihan') dan nanti TKA (jenis='tka'/'followup') — JANGAN buat
-- tabel attempt kedua di slice TKA nanti. paket_json menyimpan SELURUH paket
-- server-side (soal + opsiAsli + permutasi + kunciRaw + pembahasan);
-- jawaban_json menyimpan jawaban mentah murid; skor numeric 0-100 1 desimal.
CREATE TABLE IF NOT EXISTS naranusa.percobaan (
    attempt_id text PRIMARY KEY,
    username text NOT NULL REFERENCES naranusa.akun (username),
    mapel text NOT NULL, jenis text NOT NULL,
    paket_json jsonb NOT NULL, jawaban_json jsonb,
    skor numeric, skor_per_indikator_json jsonb,
    mulai_pada timestamptz NOT NULL DEFAULT now(),
    selesai_pada timestamptz, terlambat boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_percobaan_username
    ON naranusa.percobaan (username);
