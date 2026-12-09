# API Fase 1 — Auth & Me (Slice 1)

Dokumentasi slice 1 (diperbaiki dari handler asli — versi sebelumnya terpotong
saat ekstraksi). Semua endpoint dijangkau via satu route:

- `POST /api/exec`
- Body JSON wajib punya field `action` (string).
- Response selalu JSON envelope: `{ "ok": true, ... }` atau `{ "ok": false, "error": { "code": ..., "message": ... } }`.
- Autentikasi sesi memakai token yang dikirim sebagai field `token` di body (dipakai handler di balik layar).
- Sesi berlaku 12 jam; token opaque (UUID, disimpan ter-hash). Lockout: 5x password salah → terkunci 15 menit.
- Hash password: legacy `SHA-256(pepper + ':' + salt + ':' + password)` dimigrasikan transparan ke `bcrypt(pepper.slice(0,32) + ':' + password, 10)` saat login sukses.

## Env var (nama saja)

- `DATABASE_URL`
- `NARANUSA_PEPPER`
- `DB_SCHEMA`

## Kode error yang dipakai

- `BAD_REQUEST` — body bukan JSON valid, atau `action` tidak dikenal.
- `VALIDATION` — parameter tidak valid (pesan menjelaskan yang salah).
- `UNAUTHORIZED` — token tidak ada, tidak valid, atau kedaluwarsa; juga untuk semua kegagalan login (termasuk akun terkunci — pesannya sama: "Username atau password salah.").
- `FORBIDDEN` — peran tidak berhak, atau aktor tidak berhak atas target.
- `NOT_FOUND` — entitas (mis. akun) tidak ditemukan.
- `BUSY` — server sibuk, coba lagi sebentar (lock timeout DB).
- `INTERNAL` — kesalahan tak terduga di server.

## Endpoint

### `auth.login`

Request: `{ "action": "auth.login", "username": string, "password": string }`

Response sukses: `{ "ok": true, "token": string, "username": string, "peran": "murid" | "orang_tua" | "guru" | "pemilik_admin" }`

Catatan: semua kegagalan (username tidak ada, password salah, akun terkunci) mengembalikan `UNAUTHORIZED` + pesan "Username atau password salah.". Login sukses mereset `gagal_beruntun`, membuat sesi 12 jam, dan memigrasi hash legacy ke bcrypt. Audit: `login_ok`, `login_gagal`, `akun_terkunci`.

### `auth.logout`

Request: `{ "action": "auth.logout", "token": string }`

Response sukses: `{ "ok": true }`

Catatan: menghapus baris sesi. Audit: `logout`.

### `auth.resetPassword`

Request: `{ "action": "auth.resetPassword", "token": string, "username": string, "password": string }`

Response sukses: `{ "ok": true, "username": string }`

Catatan: hanya `pemilik_admin` (untuk siapa saja) atau `orang_tua`/`guru` yang terpetakan ke murid target. Password baru: murid tepat 6 karakter, dewasa tepat 8 karakter, tanpa whitespace, bukan password umum/berurutan/sama semua. Reset menghapus SEMUA sesi target. Bila target tidak ditemukan dan aktor bukan pemilik → `FORBIDDEN`; bila pemilik → `NOT_FOUND`. Audit: `reset_password`.

### `me.get`

Request: `{ "action": "me.get", "token": string }`

Response sukses: `{ "ok": true, "username": string, "peran": string, "nama_tampilan": string, "karakter": string }`

Catatan: `nama_tampilan` fallback ke username, `karakter` fallback ke `"nara"`.

### `me.setKarakter`

Request: `{ "action": "me.setKarakter", "token": string, "karakter": string, "username"?: string }`

Response sukses: `{ "ok": true, "karakter": string }`

Catatan: karakter valid: `nara, nusa, sari, bima, dita, rafi, lina, wayan`. Murid hanya boleh mengubah karakter sendiri; `orang_tua`/`guru` hanya murid yang terpetakan; `pemilik_admin` boleh siapa saja (bila `username` diisi). Target bukan murid → `FORBIDDEN` "Target bukan murid."; tanpa pemetaan → `FORBIDDEN` "Anda hanya boleh mengubah karakter murid yang terpetakan ke Anda.". Audit: `karakter_diubah`.

### `me.setNamaTampilan`

Request: `{ "action": "me.setNamaTampilan", "token": string, "nama_tampilan": string, "username"?: string }`

Response sukses: `{ "ok": true, "username": string, "nama_tampilan": string }`

Catatan: `nama_tampilan` 1–24 karakter setelah trim. Aturan target sama seperti `me.setKarakter` (pesan FORBIDDEN memakai "nama tampilan"). Audit: `nama_tampilan_diubah`.

### `akun.setNamaTampilan`

Request: `{ "action": "akun.setNamaTampilan", "token": string, "username": string, "nama_tampilan": string }`

Response sukses: `{ "ok": true, "username": string, "nama_tampilan": string }`

Catatan: hanya `pemilik_admin` dan `orang_tua` (orang tua hanya untuk murid yang terpetakan, dan target harus murid — bila bukan murid: `FORBIDDEN` "Anda hanya boleh mengubah nama tampilan murid."). Audit: `nama_tampilan_diubah`.

## Latihan (Slice 2)

Tujuh aksi, semuanya hanya untuk peran `murid` (peran lain → `FORBIDDEN`).
Tidak ada aksi latihan yang menulis ke `progres` — `progres` hanya ditulis
oleh `answers.submit` (bukan bagian slice ini). `latihan.kumpulK4` dan
`latihan.kumpul` juga tidak menulis ke Sheet/DB apa pun (idempotent, hanya
menilai).

### `latihan.getTopikK4`

Request: `{ "action": "latihan.getTopikK4", "token": string, "subjectId": string }`

Response sukses: `{ "ok": true, "subjectId": string, "bab": [{ "bab": string, "chapter": string, "topik": [{ "topicId": string, "title": string, "jumlahPg": number, "jumlahIsian": number }], "jumlahPg": number, "jumlahIsian": number }], "mode": [{ "id": string, "label": string, "topicIds": string[], "jumlahPg": number, "jumlahIsian": number }] }`

Catatan: `subjectId` harus salah satu dari 9 subject K4 (`matematika`, `bahasa-indonesia`, `ipas`, `pendidikan-pancasila`, `teknologi-informasi-komunikasi`, `pendidikan-agama-islam`, `pjok`, `seni`, `bahasa-inggris`); selain itu `VALIDATION` "subjectId tidak valid.". Hanya bab yang punya soal yang tampil. Hitungan `mode` hanya dari soal cluster `erlangga` (dengan filter `~teks` pada `sourceLocator` bila ada). Bila tidak ada bab: `LATIHAN_BELUM_ADA` "Belum ada soal untuk mata pelajaran ini.".

### `latihan.getPaketK4`

Request: `{ "action": "latihan.getPaketK4", "token": string, "subjectId": string, "topicIds": string[], "jumlah": 10 | 15 | 20, "mode"?: string }`

Response sukses: `{ "ok": true, "subjectId": string, "topicIds": string[], "mode": string, "jumlahDiminta": number, "jumlahDiberi": number, "jumlahIsianDiminta": number, "jumlahIsianDiberi": number, "kurang": boolean, "questions": [{ "id": string, "subjectId": string, "topicId": string, "stem": string, "sourceIds": string[], "sourceLocator": string, "cp_ref": string, "atp_goal_id": string, "difficulty": string, "version": number, "type": "multiple-choice" | "isian", "choices"?: string[] }] }`

Catatan: `topicIds` boleh membawa akhiran `~<filter>` (filter substring `sourceLocator`, case-insensitive). `mode` bila diisi harus `uts-ganjil`/`uas-ganjil`/`uts-genap`/`uas-genap` — mode apapun berarti hanya soal cluster `erlangga`. Rotasi v2: soal yang terakhirnya benar disisihkan dulu (soal segar didahulukan), top-up dari soal benar yang paling lama dulu; isian dibatasi `min(floor(jumlah/3), 5)` (10→3, 15→5, 20→5); tanpa pengulangan dalam satu paket. Paket TIDAK memuat kunci/jawaban/penjelasan. `kurang = true` bila soal yang tersedia kurang dari `jumlah`.

### `latihan.kumpulK4`

Request: `{ "action": "latihan.kumpulK4", "token": string, "subjectId": string, "questionIds": string[], "jawaban": { [questionId]: number | string }, "waktu"?: { [questionId]: number }, "durasiDetik"?: number, "mode"?: string, "topicIds"?: string[] }`

Response sukses: `{ "ok": true, "skor": number, "benar": number, "total": number, "durasiDetik": number | null, "rataDetikPerSoal": number | null, "perTopik": [{ "topicId": string, "title": string, "benar": number, "total": number, "rataDetikPerSoal": number | null }], "perJenis": { "pg": { "benar": number, "total": number }, "isian": { "benar": number, "total": number } }, "hasil": [{ "id": string, "topicId": string, "benar": boolean, "kunci": string, "pembahasan": string, "jawabanmu": string | null, "detik": number | null }], "mode"?: string, "topicIds"?: string[] }`

Catatan: jawaban PG = angka 0–3; jawaban isian = teks (maks 200 karakter, kosong = belum dijawab). `skor` 1 desimal. `mode`/`topicIds` hanya di-echo bila ada di request. Kunci + pembahasan baru muncul di sini (setelah kumpul). `subjectId` tidak dikenal → `VALIDATION` "subjectId tidak dikenal." (beda pesan dengan getTopikK4/getPaketK4).

### `latihan.kumpul`

Sama seperti `latihan.kumpulK4` tetapi tanpa `subjectId` (soal boleh dari subject manapun; judul topik dicari dari subject soal itu sendiri) dan tanpa echo `mode`/`topicIds`.

Request: `{ "action": "latihan.kumpul", "token": string, "questionIds": string[], "jawaban": object, "waktu"?: object, "durasiDetik"?: number }`

### `latihan.getTopik` (Kelas 6)

Request: `{ "action": "latihan.getTopik", "token": string, "mapel": "mtk" | "bi" }`

Response sukses: `{ "ok": true, "mapel": string, "buku": [{ "sumber_id": string, "judul": string }], "bab": [{ "bab": string, "sumber_id": string, "subbab": [{ "subbab": string, "jumlah": number }], "jumlah": number }], "mode": [{ "id": string, "label": string, "bab": string[], "jumlah": number }] }`

Catatan: hanya soal Kelas 6 dengan `mode = 'latihan'` dan `status = 'lolos'` yang dihitung. Bila tidak ada bab: `LATIHAN_BELUM_ADA` "Belum ada soal latihan untuk mapel ini.".

### `latihan.getPaket` (Kelas 6)

Request: `{ "action": "latihan.getPaket", "token": string, "mapel": "mtk" | "bi", "mode"?: string, "bab": string[], "jumlah": 10 | 15 | 20 }`

Response sukses: `{ "ok": true, "attemptId": string, "mapel": string, "jenis": "latihan", "durasiMenit": 0, "totalSoal": number, "stimuli": [{ "id": string, "jenis": string, "isi": string }], "questions": [{ "id": string, "stimulus_id": string, "tipe_soal": "pg" | "mcma" | "kategori" | "isian", "pertanyaan": string, "opsi": string[], "indikator_tka": string, "level": string, "bab": string, "subbab": string }], "mode": string, "bab": string[], "jumlahDiminta": number, "jumlahDiberi": number, "kurang": boolean, "isianCapBestEffort"?: true }`

Catatan: `mode` default `'per-bab'` (hanya label, tidak memfilter soal). Rotasi v2 sama seperti K4 (segar dulu, top-up benar tertua dulu). Soal BI dikelompokkan per stimulus setelah disusun. `attemptId` 16 karakter hex; paket lengkap (termasuk kunci + pembahasan + permutasi opsi) disimpan server-side di tabel `percobaan` dan TIDAK dikirim ke frontend. `terlambat` selalu `false` untuk latihan (`durasiMenit = 0`).

### `latihan.submit` (Kelas 6)

Request: `{ "action": "latihan.submit", "token": string, "attemptId": string, "jawaban": { [questionId]: number | number[] | string }, "waktu"?: { [questionId]: number }, "durasiDetik"?: number }`

Response sukses: `{ "ok": true, "skor": number, "benar": number, "total": number, "terlambat": boolean, "skorPerIndikator": { [indikator]: { "benar": number, "total": number } }, "hasil": [{ "id": string, "benar": boolean, "kunci": string, "pembahasan": string, "detik": number | null }], "perBab": [{ "bab": string, "benar": number, "total": number, "rataDetikPerSoal": number | null }], "durasiDetik": number | null, "rataDetikPerSoal": number | null }`

Catatan: menulis attempt (jawaban, skor, selesai) + `riwayat_jawaban` per soal (`topic_id` = judul bab) dalam satu transaksi; submit kedua pada attempt yang sama → `VALIDATION` "Paket ini sudah dikumpulkan."; attempt tidak ditemukan → `NOT_FOUND` "Paket tidak ditemukan.". Penilaian: PG = satu huruf kunci (huruf dihitung dari opsi tampil via permutasi); MCMA = himpunan huruf harus sama persis; kategori = 3 pernyataan harus sama persis; isian = normalisasi pecahan/desimal/ribuan + alternatif. `durasiDetik` dihitung server-side (selesai − mulai attempt).

## Skema tambahan slice 2

`supabase/migrations/0003_kelas6_fase1.sql`: `bank_soal_kelas6`, `daftar_isi_kelas6`, `latihan_mode_kelas6`, `stimulus_kelas6`, `percobaan` (attempt store, dipakai bersama latihan K6 dan TKA nanti — jangan buat tabel attempt kedua).
