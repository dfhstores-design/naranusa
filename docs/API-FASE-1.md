# API Fase 1 — Auth & Me (Slice 1)

Dokumentasi parsial slice 1. Semua endpoint dijangkau via satu route:

- `POST /api/exec`
- Body JSON wajib punya field `action` (string).
- Response selalu JSON envelope: `{ "ok": true, ... }` atau `{ "ok": false, "error": { "code": ..., "message": ... } }`.
- Autentikasi sesi memakai token yang dikirim sebagai field `token` di body (dipakai handler di balik layar).

## Env var (nama saja)

- `DATABASE_URL`
- `NARANUSA_PEPPER`
- `DB_SCHEMA`

## Kode error yang dipakai

- `BAD_REQUEST` — body bukan JSON valid, atau `action` tidak dikenal / parameter tidak valid.
- `UNAUTHORIZED` — token tidak ada, tidak valid, atau kedaluwarsa.
- `FORBIDDEN` — peran tidak berhak, atau aktor tidak berhak atas target.
- `NOT_FOUND` — entitas (mis. akun) tidak ditemukan.
- `CONFLICT` — bentrok data (mis. nama tampilan sudah dipakai bila relevan).
- `LOCKED` — akun terkunci karena percobaan login gagal berulang.
- `INTERNAL` — kesalahan tak terduga di server.

## Endpoint

### `auth.login`

Request:
