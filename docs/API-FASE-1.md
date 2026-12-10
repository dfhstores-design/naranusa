# API Fase 1 — Auth, Latihan & Latihan Inti (Slice 1–3)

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
- `POSTGRES_URL`
- `NARANUSA_PEPPER`
- `DB_SCHEMA`

`POSTGRES_URL` (disinkronisasi otomatis oleh integrasi Supabase–Vercel, Production) didahulukan; `DATABASE_URL` sebagai fallback (lokal/Preview).
Catatan: parameter `sslmode` di dalam connection string dihapus oleh kode agar opsi SSL eksplisit yang berlaku (pooler Supabase memakai rantai sertifikat yang tidak diverifikasi).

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

## Latihan inti (Slice 3)

Lima aksi latihan biasa Kelas 4 (jalur belajar utama). `answers.submit` adalah
SATU-SATUNYA penulis `progres` — handler latihan slice 2 tidak menulis progres.

### `subjects.list`

Request: `{ "action": "subjects.list", "token": string }`

Response sukses: `{ "ok": true, "subjects": [{ "id": string, "name": string, "shortName": string, "icon": string, "color": string, "tint": string, "description": string, "soalTersedia": number, "soalBebas": number, "soalErlangga": number }] }`

Catatan: semua peran boleh. Hitungan hanya dari soal dengan `learner_availability = 'available'` dan `review_status` bukan `'rejected'`; cluster kosong/NULL dihitung sebagai `bebas`. Selalu 9 mapel, urutan tetap.

### `topics.list`

Request: `{ "action": "topics.list", "token": string, "subjectId": string }`

Response sukses: `{ "ok": true, "topics": [{ "id": string, "subjectId": string, "title": string, "chapter": string, "objective": string, "soalTersedia": number, "soalBebas": number, "soalErlangga": number }] }`

Catatan: semua peran boleh. `subjectId` harus salah satu dari 9 subject K4, selain itu `VALIDATION` "subjectId tidak valid.". Hitungan soal sama seperti `subjects.list`, per topik.

### `questions.forTopic`

Request: `{ "action": "questions.forTopic", "token": string, "topicId": string, "cluster"?: "erlangga" | "bebas" }`

Response sukses: `{ "ok": true, "questions": [{ "id": string, "subjectId": string, "topicId": string, "type": "multiple-choice" | "isian", "stem": string, "choices"?: string[], "sourceIds": string[], "sourceLocator": string, "cp_ref": string, "atp_goal_id": string, "difficulty": string, "version": number }], "sudahBenar": string[] }`

Catatan: semua peran boleh. `topicId` kosong → `VALIDATION` "topicId wajib diisi."; topik tidak dikenal → `NOT_FOUND` "Topik tidak ditemukan."; `cluster` selain `erlangga`/`bebas` → `VALIDATION` "cluster harus \"erlangga\" atau \"bebas\".". Soal HANYA yang `available` dan tidak `rejected`; `choices` harus array tepat 4 string (soal rusak dilewati); type selain PG/isian dilewati. Paket TIDAK PERNAH berisi `answer_index`/`answer_text`/`explanation`. `sudahBenar` = id soal yang hasil TERAKHIRNYA benar untuk (pemanggil, topik ini), diurutkan waktu benar menaik.

### `answers.submit`

Request (PG): `{ "action": "answers.submit", "token": string, "questionId": string, "choice": 0 | 1 | 2 | 3 }`
Request (isian): `{ "action": "answers.submit", "token": string, "questionId": string, "answer": string }`

Response sukses: `{ "ok": true, "recorded": true }` — HANYA itu (feedback ditunda v13.6.0: tanpa benar/salah, tanpa kunci, tanpa pembahasan, tanpa progres).

Catatan: hanya peran `murid` (peran lain → `FORBIDDEN`). `questionId` kosong → `VALIDATION` "questionId wajib diisi."; soal tidak ada → `NOT_FOUND` "Soal tidak ditemukan."; soal tidak `available` atau `rejected` → `FORBIDDEN` "Soal ini tidak tersedia untuk latihan.". PG: `choice` harus angka bulat 0–3, selain itu `VALIDATION` "choice harus angka 0–3.". Isian: `choice` tidak boleh ada (`VALIDATION` "soal isian memakai answer, bukan choice."); `answer` string tidak kosong, maks 200 karakter; penilaian memakai normalisasi isian (pecahan `p/q` → desimal, koma desimal Indonesia, titik ribuan) + alternatif. Type lain → `VALIDATION` "type soal tidak dikenal.". Menulis `progres` (upsert per (username, topik): percobaan +1, benar +1 bila benar, terakhir = sekarang) + satu baris `riwayat_jawaban` DALAM SATU transaksi (pengganti `withDocLock_` GAS yang tidak atomik). Tidak ada penolakan submit ganda — tiap jawaban menambah percobaan + satu baris riwayat. Tidak ada audit.

### `progress.get`

Request: `{ "action": "progress.get", "token": string, "username"?: string }`

Response sukses: `{ "ok": true, "progress": [{ "username": string, "topicId": string, "percobaan": number, "benar": number, "terakhir_pada": string }] }`

Catatan: tanpa `username` → progres sendiri. Bila `username` diisi dan berbeda dari pemanggil: `pemilik_admin` boleh siapa saja; `orang_tua`/`guru` hanya murid yang terpetakan ke dia (tabel `wali_murid`); murid lain → `FORBIDDEN` "Anda hanya boleh melihat progres sendiri.". Target tidak ada di akun → `NOT_FOUND` "Akun tidak ditemukan.". Hasil diurutkan `topic_id` ASC (GAS tidak mengurutkan — penyimpangan kecil demi determinisme).

## Skema tambahan slice 3

Tidak ada migrasi baru. `supabase/migrations/0004_riwayat_tanpa_fk.sql` (lepas FK `question_id → bank_soal` di `riwayat_jawaban` + `tandai_sulit`, diputuskan Andri 10 Des 2026) sudah diterapkan ke staging bersama 0003 — soal K6 boleh tercatat di riwayat/tandai walau id-nya tidak ada di `bank_soal`.

## TKA (Slice 4)

Semua action dipanggil lewat `POST /api/exec` dengan field `action`.

### `tka.getPackage`

Request:

```json
{
  "action": "tka.getPackage",
  "token": "<token murid>",
  "mapel": "bi | mtk",
  "paket": "1"
}
```

`paket` opsional. Bila tidak dikirim, sistem memilih paket acak.

Response sukses:

```json
{
  "ok": true,
  "attemptId": "attempt-...",
  "mapel": "bi",
  "jenis": "tka",
  "durasiMenit": 75,
  "totalSoal": 30,
  "stimuli": [],
  "questions": [],
  "paket": "1"
}
```

Catatan:
- `questions` TIDAK berisi `kunciRaw`, `pembahasan`, `opsiAsli`, atau `opsiAsliIdx`.
- Khusus `mapel: "bi"`, soal dengan stimulus dikelompokkan berurutan.
- Isian maksimal 5 soal.
- Error utama: `VALIDATION`, `UNAUTHORIZED`, `FORBIDDEN`, `TKA_BELUM_LENGKAP`.

### `tka.submit`

Request:

```json
{
  "action": "tka.submit",
  "token": "<token murid>",
  "attemptId": "attempt-...",
  "jawaban": {
    "<questionId>": "<jawaban>"
  }
}
```

`jawaban` harus objek, bukan array.

Response sukses:

```json
{
  "ok": true,
  "skor": 83.3,
  "benar": 25,
  "total": 30,
  "terlambat": false,
  "skorPerIndikator": {
    "ind-1": {
      "benar": 25,
      "total": 30
    }
  },
  "hasil": [
    {
      "id": "soal-...",
      "benar": true,
      "kunci": "A",
      "pembahasan": "pembahasan"
    }
  ]
}
```

Catatan:
- Skor dihitung: `Math.round((benar / total) * 1000) / 10`.
- `hasil` menyertakan kunci dan pembahasan untuk ditampilkan setelah submit.
- `terlambat` dihitung dari `paket_json.mulaiPada` dan `durasiMenit`.
- Submit yang sudah selesai akan menghasilkan `VALIDATION` dengan pesan `Paket ini sudah dikumpulkan.`
- Error lain: `NOT_FOUND`, `BUSY`, `INTERNAL`.

### `tka.followUp`

Request:

```json
{
  "action": "tka.followUp",
  "token": "<token murid>",
  "mapel": "bi | mtk"
}
```

Response sukses:

```json
{
  "ok": true,
  "attemptId": "attempt-...",
  "mapel": "bi",
  "jenis": "followup",
  "durasiMenit": 15,
  "totalSoal": 5,
  "stimuli": [],
  "questions": []
}
```

Catatan:
- Tidak ada field `paket`.
- Sistem membaca `skor_per_indikator_json` attempt TKA terakhir yang sudah selesai.
- Dipilih 5 soal dari indikator terlemah secara round-robin dengan fallback acak.
- Error: `VALIDATION` bila mapel salah atau belum ada attempt TKA selesai, `TKA_BELUM_LENGKAP` bila bank soal TKA kosong.

## Tandai sulit (Slice 5)

Action: `tandai.tambah`, `tandai.hapus`, `tandai.list`.

### Payload

- `tandai.tambah`: `{ token: string, questionId: string }`
- `tandai.hapus`: `{ token: string, questionId: string }`
- `tandai.list`: `{ token: string, topicId?: string, questionId?: string, murid?: string }`

### Return

- `tandai.tambah`: `{ ok: true, ditandai: true, sudahAda: boolean }`
- `tandai.hapus`: `{ ok: true, dihapus: true, questionId: string }`
- `tandai.list`: `{ ok: true, tandai: Array<{ questionId: string, topicId: string, jumlah: number, murid: string[] }> }`

List `tandai` berisi agregasi per `question_id`, diurutkan berdasarkan `jumlah` DESC lalu `questionId` ASC. Frontend menggabungkan sendiri dengan `admin.questions.list`; list tidak berisi teks soal.

### Peran

- `tandai.tambah`: `murid`
- `tandai.hapus`: `murid`
- `tandai.list`: `orang_tua`, `guru`, `pemilik_admin`

### Kode error

- `VALIDATION`: `questionId wajib diisi.`
- `NOT_FOUND`: `Soal tidak ditemukan.` / `Tanda tidak ditemukan.`
- `FORBIDDEN`: `Soal ini tidak tersedia untuk latihan.` / `Murid ini bukan tanggungan Anda.` / `Peran Anda tidak boleh melakukan ini.`
- `UNAUTHORIZED`: `Sesi tidak valid atau sudah berakhir. Masuk lagi.`
- `BUSY`: `Server sibuk, coba lagi sebentar.`

### Penyimpangan K6 yang disengaja

GAS hanya mencari `Bank_Soal` (K4) sehingga id soal K6 akan `NOT_FOUND`. API baru sengaja lookup dua tahap: K4 dulu (`bank_soal`), lalu K6 (`bank_soal_kelas6`).

Aturan K6: `status` harus `'lolos'`; selain itu `FORBIDDEN 'Soal ini tidak tersedia untuk latihan.'`. `topic_id` yang disimpan adalah nilai kolom `bab`. Migrasi 0004 melepas FK `tandai_sulit.question_id` untuk mengizinkan soal K6 ditandai.

## Admin soal (Slice 6A)

Endpoint tetap `POST /api/exec` dengan envelope `{action, ...payload}`.

### `admin.questions.list`

- **Peran:** `orang_tua`, `guru`, `pemilik_admin`.
- **Payload:** `{ token, subjectId?, topicId?, reviewStatus?, cluster? }`
- **Filter:**
  - `subjectId`, `topicId`, `reviewStatus` cocok persis.
  - `cluster` hanya `"erlangga"` atau `"bebas"`; nilai lain `VALIDATION`.
  - Kolom `cluster` kosong/`NULL` diperlakukan sebagai `"bebas"`.
- **Return:** `{ questions: [...] }`
  - Tiap soal mengembalikan field publik.
  - Kunci hanya untuk `guru` dan `pemilik_admin`:
    - PG: `answerIndex`
    - Isian: `answerText`, `alternatives`
  - `choices` dan `sourceIds` di-parse dari `jsonb` menjadi array.
  - `ai_metadata` di-unwrap menjadi string.
- **Urutan:** `ORDER BY id ASC` (penyimpangan deterministik dari GAS).

### `admin.questions.create`

- **Peran:** `orang_tua`, `guru`, `pemilik_admin`.
- **Payload:** `{ token, question }`
- **Validasi:** sesuai `validateQuestion_` GAS, kecuali cek duplikat `id` dijalankan di dalam transaksi.
- **Duplikat id:** `CONFLICT 'id sudah dipakai.'`
- **Return:** `{ id, version: 1 }`
- **Audit:** `soal_dibuat` dengan rincian `id (topicId)`.

### `admin.questions.update`

- **Peran:** `guru`, `pemilik_admin`.
- **Payload:** `{ token, question }`
- **Wajib:** `question.id` string tidak kosong.
- **Perilaku:** field yang tidak dikirim dilengkapi dari baris lama, lalu divalidasi.
- **Return:** `{ id, version: newVersion }`
- **Error:** `NOT_FOUND 'Soal tidak ditemukan.'`
- **Audit:** `soal_diubah` dengan rincian `id -> vNEW_VERSION`.

### `admin.import`

- **Peran:** `orang_tua`, `guru`, `pemilik_admin`.
- **Payload:** `{ token, questions }`
- **Validasi payload:**
  - `questions` array minimal 1 soal.
  - Maksimal `100` soal.
- **Hasil:** sukses sebagian. Baris valid tetap masuk, baris tidak valid masuk `errors`.
- **Return:** `{ accepted, rejected, errors }`
- **Audit:** `soal_diimpor` dengan rincian `diterima X, ditolak Y dari N`.

### `admin.review`

- **Peran:** `guru`, `pemilik_admin`.
- **Payload:** `{ token, topicId, status, catatan? }`
- **Topik:** harus ada di `TOPICS`.
- **Status:** `Belum ditinjau`, `Ditinjau`, `Diedit`.
- **Upsert:** tabel `tinjauan` tidak punya `UNIQUE(topic_id)`, jadi pakai `SELECT` lalu `INSERT`/`UPDATE`.
- **Return:** `{ topicId, status }`
- **Audit:** `tinjauan_topik` dengan rincian `topicId -> status`.

### `admin.pullBank`

- **Peran:** `pemilik_admin` saja.
- **Payload:** `{ token, mapel }`
- **Mapel didukung:** `mtk`, `tik`, `bi`, `ipas`, `pp`, `pai`, `pjok`, `seni`, `inggris`.
- **Keamanan:** URL selalu dibangun dari konstanta `https://raw.githubusercontent.com/dfhstores-design/bank-soal-sd/main/json/kelas-4/<mapel>.json`. Body tidak pernah bisa membawa URL. Host diverifikasi sebelum fetch.
- **Fetch:** di luar transaksi/lock, timeout 60 detik via `AbortSignal.timeout`.
- **Dedupe:** lewati soal yang `id` atau stem ternormalisasi sudah ada. Dedupe `id` dari validasi dianggap `sudahAda`, bukan `ditolak`.
- **Mode:** append-only, tidak pernah `UPDATE`/`DELETE`.
- **Batas error:** maksimal 20 error dilaporkan.
- **Batas waktu:** 300 detik; bila terlampaui, berhenti dan `selesai: false`.
- **Return:** `{ mapel, total, ditambah, sudahAda, ditolak, errors, selesai, sisa }`
- **Audit:** `soal_ditarik_bank` dengan rincian `mapel: ditambah X, sudah ada Y, ditolak Z dari N`.

### Kode error

| Kode | Makna |
| --- | --- |
| `UNAUTHORIZED` | Token tidak valid/kadaluarsa |
| `FORBIDDEN` | Peran tidak diizinkan |
| `VALIDATION` | Payload/topik/status/konten soal tidak valid |
| `CONFLICT` | `id` soal sudah dipakai |
| `NOT_FOUND` | Soal tidak ditemukan |
| `INVALID` | Gagal fetch/parse repo bank soal |
| `BUSY` | Lock timeout |
| `INTERNAL` | Error tak terduga |
## Admin akun, audit, wali (Slice 6B)

Endpoint: `POST /api/exec`

Semua action di bawah hanya boleh dipanggil oleh peran `pemilik_admin`.

### admin.accounts.list

Payload:

```json
{ "token": "string" }
```

Return:

```json
{
  "ok": true,
  "accounts": [
    {
      "username": "string",
      "peran": "string",
      "gagal_beruntun": "number",
      "terkunci_sampai": "string ISO atau ''",
      "dibuat_oleh": "string atau ''",
      "dibuat_pada": "string ISO atau ''"
    }
  ]
}
```

Tidak pernah mengembalikan `password_hash` atau `salt`.

### admin.accounts.create

Payload:

```json
{
  "token": "string",
  "username": "string",
  "peran": "murid | orang_tua | guru | pemilik_admin",
  "password": "string"
}
```

Return:

```json
{ "ok": true, "username": "string", "peran": "string" }
```

### admin.audit.list

Payload:

```json
{ "token": "string", "limit?": "number" }
```

Return:

```json
{
  "ok": true,
  "audit": [
    {
      "waktu": "string ISO atau ''",
      "pelaku": "string",
      "aksi": "string",
      "rincian": "objek/string/null sesuai jsonb; null menjadi ''"
    }
  ]
}
```

`limit` default 100, maksimum 200. Urutan terbaru dulu.

### admin.wali.link

Payload:

```json
{ "token": "string", "pemegang": "string", "murid": "string" }
```

Return:

```json
{ "ok": true, "pemegang": "string", "murid": "string", "peran_pemegang": "string" }
```

### admin.wali.unlink

Payload:

```json
{ "token": "string", "pemegang": "string", "murid": "string" }
```

Return:

```json
{ "ok": true, "pemegang": "string", "murid": "string" }
```

### admin.wali.list

Payload:

```json
{ "token": "string", "pemegang?": "string", "murid?": "string" }
```

Return:

```json
{
  "ok": true,
  "wali": [
    {
      "pemegang": "string",
      "murid": "string",
      "peran_pemegang": "string",
      "dibuat_oleh": "string",
      "dibuat_pada": "string ISO atau ''"
    }
  ]
}
```

### Kode error

- `UNAUTHORIZED` — sesi tidak valid atau berakhir.
- `FORBIDDEN` — peran bukan `pemilik_admin`.
- `VALIDATION` — input tidak valid.
- `CONFLICT` — username akun sudah dipakai.
- `NOT_FOUND` — akun atau pemetaan tidak ditemukan.
- `ALREADY_LINKED` — murid sudah punya pemegang.
- `BUSY` — server sibuk / lock timeout.

## Gating langganan (Slice Gating)

### Pemetaan GRATIS vs BERBAYAR

| Action | Jenjang gating | Status |
|---|---|---|
| `latihan.getPaketK4` | K4 | BERBAYAR |
| `latihan.kumpulK4`, `latihan.kumpul` | K4 | BERBAYAR |
| `latihan.getPaket` | K6 | BERBAYAR |
| `latihan.submit` | K6 | BERBAYAR |
| `tka.getPackage`, `tka.submit`, `tka.followUp` | K6 + flag TKA | BERBAYAR |
| `latihan.getTopikK4`, `latihan.getTopik` | — | GRATIS |
| `subjects.list`, `topics.list`, `questions.forTopic`, `answers.submit`, `progress.get` | — | GRATIS |
| `tandai.tambah`, `tandai.hapus`, `tandai.list` | — | GRATIS |
| `auth.*`, `me.*`, `akun.setNamaTampilan` | — | GRATIS |
| `admin.*` | — | GRATIS dari gating |

### Cara kerja trial auto-start + tenggang

- Trial 7 hari mulai saat anak pertama kali membuka fitur berbayar.
- Trial 1x per anak per jenjang.
- Masa tenggang 3 hari setelah langganan habis: akses penuh + spanduk peringatan.
- Status tersimpan hanyalah cache; status asli dihitung dari tanggal oleh `premium.ts`.

### Endpoint langganan

#### `langganan.status`

Peran: `murid`, `orang_tua`, `pemilik_admin`.

Return:
`ok({ username, langganan: [{ jenjang, status, premium, via, tka, dalam_tenggang, peringatan, trial_tersisa_hari, habis_pada }, ...] })`

#### `admin.langganan.aktifkan`

Peran: `pemilik_admin`.

Parameter:
`{ token, username, jenjang, paket: 'standar' | 'k6_tka', durasi_hari: 30 | 90, upgrade?: boolean }`

Return:
`ok({ username, jenjang, tka, mulai_pada, habis_pada, status: 'aktif' })`

#### `admin.langganan.beriManual`

Peran: `pemilik_admin`.

Parameter:
`{ token, username, jenjang, tka?: boolean, berlaku_sampai?: string | null, alasan?: string }`

Return:
`ok({ username, jenjang, tka, berlaku_sampai, aktif: true })`

#### `admin.langganan.cabutManual`

Peran: `pemilik_admin`.

Parameter:
`{ token, username, jenjang }`

Return:
`ok({ username, jenjang, aktif: false })`

### Nama audit

- `trial_mulai`
- `langganan_diaktifkan`
- `langganan_upgrade_tka`
- `premium_manual_diberi`
- `premium_manual_dicabut`

### Harga sebagai konfigurasi

Harga TIDAK ditulis sebagai literal di SQL/TypeScript.

Nama env yang disarankan:
- `HARGA_RP_STANDAR_30_HARI`
- `HARGA_RP_K6_TKA_30_HARI`
- `HARGA_RP_STANDAR_90_HARI`
- `HARGA_RP_K6_TKA_90_HARI`

### Keputusan pemilik aplikasi

- Trial K6 mencakup TKA (dikonfirmasi Andri 10 Des 2026).
