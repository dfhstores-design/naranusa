import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Next.js exports to the repository subfolder", () => {
  const config = read("next.config.ts");
  assert.match(config, /output:\s*"export"/);
  assert.match(config, /basePath:\s*"\/naranusa"/);
  assert.match(config, /trailingSlash:\s*true/);
});

test("API routes are only the Vercel exec, webhook, and cron entries; the static export never ships them", () => {
  // Fase 1: POST /api/exec tinggal di repo ini untuk deploy Vercel, sementara
  // frontend tetap static-export ke GitHub Pages. Fase 2 Slice 4B menambah
  // POST /api/webhook/lynk (notifikasi pembayaran) dan GET
  // /api/cron/pengingat-langganan (Vercel Cron H-3). Yang dijaga: tidak ada
  // route lain, tidak ada Supabase JS client, dan hasil export (bila sudah
  // di-build) tidak pernah memuat /api.
  const apiDir = new URL("../src/app/api", import.meta.url);
  assert.equal(existsSync(new URL("../src/app/api/exec/route.ts", import.meta.url)), true);
  assert.equal(existsSync(new URL("../src/app/api/webhook/lynk/route.ts", import.meta.url)), true);
  assert.equal(existsSync(new URL("../src/app/api/cron/pengingat-langganan/route.ts", import.meta.url)), true);
  const entries = readdirSync(apiDir).sort();
  assert.deepEqual(entries, ["cron", "exec", "webhook"]);
  assert.deepEqual(readdirSync(new URL("../src/app/api/exec", import.meta.url)), ["route.ts"]);
  assert.deepEqual(readdirSync(new URL("../src/app/api/webhook", import.meta.url)), ["lynk"]);
  assert.deepEqual(readdirSync(new URL("../src/app/api/webhook/lynk", import.meta.url)), ["route.ts"]);
  assert.deepEqual(readdirSync(new URL("../src/app/api/cron", import.meta.url)), ["pengingat-langganan"]);
  assert.deepEqual(readdirSync(new URL("../src/app/api/cron/pengingat-langganan", import.meta.url)), ["route.ts"]);
  assert.equal(existsSync(new URL("../src/lib/supabase.ts", import.meta.url)), false);
  assert.doesNotMatch(read("package.json"), /@supabase\/supabase-js/);
  if (existsSync(new URL("../out", import.meta.url))) {
    assert.equal(existsSync(new URL("../out/api", import.meta.url)), false);
  }
});

test("student curriculum uses metadata rather than importing the question bank", () => {
  assert.doesNotMatch(read("src/content/curriculum.ts"), /question-bank/);
  assert.doesNotMatch(read("src/components/quiz-screen.tsx"), /question-bank/);
});

test("API wrapper grades through GAS and the worker only caches static app resources", () => {
  assert.match(read("src/components/quiz-screen.tsx"), /"answers\.submit"/);
  assert.match(read("src/components/quiz-screen.tsx"), /"questions\.forTopic"/);
  const worker = read("public/sw.js");
  assert.match(worker, /naranusa-shell-v3/);
  assert.match(worker, /_next\/static/);
  assert.doesNotMatch(worker, /\.post\(|method:\s*["']POST/i);
});

test("deployment workflow blocks publication on public-artifact verification", () => {
  const workflow = read(".github/workflows/deploy.yml");
  assert.match(workflow, /pnpm verify:export/);
  assert.match(read("package.json"), /"verify:export"/);
});

test("login uses the approved palette and a reversible password visibility control", () => {
  const login = read("src/app/masuk/page.tsx");
  const css = read("src/app/globals.css");
  assert.match(login, /type=\{showPassword \? "text" : "password"\}/);
  assert.match(login, /aria-pressed=\{showPassword\}/);
  assert.match(login, /Tampilkan kata sandi/);
  assert.match(login, /Sembunyikan kata sandi/);
  assert.match(css, /font-family: "Nunito Variable"/);
  assert.match(css, /\.login-art \.brand-link > span:last-child small \{[^}]*color: #2f315b/);
  assert.doesNotMatch(css, /(?:linear|radial|conic)-gradient\s*\(/i);
  assert.doesNotMatch(css, /#6654c9|#8474dc|#725de5|#4c3da2|#e9e5ff|#fcfbff|#8879df/i);
});

test("profile character selection and practice source clusters use the v6 server contract", () => {
  const profile = read("src/app/profil/page.tsx");
  const quiz = read("src/components/quiz-screen.tsx");
  const dashboard = read("src/components/learning-dashboard.tsx");
  const curriculum = read("src/content/curriculum.ts");
  const cache = read("src/lib/catalog-cache.ts");
  const jenjang = read("src/lib/jenjang.ts");
  assert.match(profile, /"me\.setKarakter"/);
  assert.match(profile, /"progress\.get"/);
  assert.match(profile, /"wayan"/);
  assert.doesNotMatch(profile, /localStorage|sessionStorage/);
  // topics.list hanya lewat cache sesi (bukan panggilan langsung dari layar):
  // beranda tidak lagi memuat topik sembilan mapel sekaligus.
  assert.doesNotMatch(dashboard, /"topics\.list"/);
  assert.match(dashboard, /getSubjectsCached/);
  assert.match(dashboard, /JenjangPicker/);
  assert.doesNotMatch(quiz, /"topics\.list"/);
  assert.match(quiz, /getTopicsCached/);
  assert.match(quiz, /cluster: sourceChoice/);
  assert.match(quiz, /soalErlangga/);
  assert.match(quiz, /soalBebas/);
  assert.match(cache, /"topics\.list"/);
  assert.match(cache, /"subjects\.list"/);
  assert.match(cache, /sessionStorage/);
  assert.doesNotMatch(cache, /localStorage/);
  // Kelas 4 + Kelas 6 terbuka (TKA Kelas 6 masih uji coba, staging-only);
  // kartu jenjang baru dorman sampai ada jenjang baru lagi.
  assert.match(jenjang, /JENJANG_TERSEDIA: number\[\] = \[4, 6\]/);
  assert.match(curriculum, /teknologi-informasi-komunikasi/);
  for (const id of ["tik-berpikir-komputasional", "tik-teknologi-informasi", "tik-sistem-komputer", "tik-jaringan-internet", "tik-analisis-data", "tik-algoritma", "tik-dampak-sosial", "tik-praktik-lintas-bidang"]) {
    assert.match(curriculum, new RegExp(id));
  }
});

test("latihan biasa v2: route splits by mapel, dashboard links to it, mode/bab/jumlah picks from getTopik", () => {
  const page = read("src/app/latihan/page.tsx");
  const screen = read("src/components/latihan-screen.tsx");
  const api = read("src/lib/api.ts");
  const dashboard = read("src/components/learning-dashboard.tsx");
  const tka = read("src/components/tka-screen.tsx");
  // Rute /latihan/ ada (file page) dan membagi Kelas 6 (?mapel=mtk) vs
  // Kelas 4 (?topicId) — rute lama Kelas 4 tidak boleh hilang.
  assert.equal(existsSync(new URL("../src/app/latihan/page.tsx", import.meta.url)), true);
  assert.equal(existsSync(new URL("../src/components/latihan.css", import.meta.url)), true);
  assert.match(page, /LatihanScreen/);
  assert.match(page, /QuizScreen/);
  assert.match(page, /params\.get\("mapel"\)/);
  assert.match(page, /MAPEL_K6\.has\(m\)/);
  assert.match(page, /<LatihanScreen mapel=\{mapel\} \/>/);
  // Layar latihan memakai ulang render soal TKA dan endpoint latihan v2.
  assert.match(screen, /QuestionBody/);
  assert.match(screen, /from "@\/components\/tka-screen"/);
  assert.match(screen, /"latihan\.getTopik"/);
  assert.match(screen, /"latihan\.getPaket"/);
  assert.match(screen, /"latihan\.submit"/);
  assert.match(screen, /Bahas soal/);
  assert.doesNotMatch(screen, /Ragu-ragu/);
  assert.doesNotMatch(screen, />Periksa</);
  // Kontrak v2: getPaket kirim mode + bab array + jumlah (bukan subbab).
  assert.match(screen, /mode: konfig\.mode/);
  assert.match(screen, /bab: konfig\.bab/);
  assert.match(screen, /jumlah: konfig\.jumlah/);
  assert.doesNotMatch(screen, /subbab,/);
  // Langkah pilih: mode -> bab/jumlah, bukan lagi daftar sub-bab.
  assert.doesNotMatch(screen, /Pilih satu sub-bab/);
  assert.match(screen, /Latihan per bab/);
  assert.match(screen, /Latihan ujian/);
  assert.match(screen, /Belum ada soal — segera hadir/);
  assert.match(screen, /Soal yang ada \{pool\} — semuanya dikasih ya/);
  // Label baru untuk pilih/ulangi.
  assert.match(screen, /Ulangi latihan ini/);
  assert.match(screen, /Pilih latihan lain/);
  assert.doesNotMatch(screen, /Ulangi sub-bab ini/);
  assert.doesNotMatch(screen, /Pilih sub-bab lain/);
  // Breakdown per bab di layar hasil.
  assert.match(screen, /perBab/);
  // Tipe API v2 tersedia; tipe v1 lama hilang.
  assert.match(api, /export type LatihanBab/);
  assert.match(api, /export type LatihanMode/);
  assert.match(api, /export type LatihanPaket/);
  assert.match(api, /export type LatihanCekHasil/);
  assert.match(api, /perBab: LatihanPerBab\[\]/);
  assert.doesNotMatch(api, /LatihanTopikItem/);
  // TKA diekspor untuk dipakai ulang (tanpa perubahan logika).
  assert.match(tka, /export function QuestionBody/);
  assert.match(tka, /export function deteksiKategori/);
  assert.match(tka, /export function bangunPayloadJawaban/);
  assert.match(tka, /export function jawabanSudah/);
  // Dashboard Kelas 6: kartu Latihan biasa terbuka, deskripsi baru, tanpa badge Segera.
  assert.match(dashboard, /href="\/latihan\?mapel=mtk"/);
  assert.match(dashboard, /href="\/latihan\?mapel=bi"/);
  for (const m of ["ipas", "pp", "inggris", "pai", "pjok"]) assert.match(dashboard, new RegExp('href="/latihan\\?mapel=' + m + '"'));
  assert.match(dashboard, /Latihan per bab &amp; ujian — semua mata pelajaran Kelas 6\./);
  assert.doesNotMatch(dashboard, /19 bab, 56 sub-bab/);
  assert.doesNotMatch(dashboard, /Segera/);
  // TKA tidak berubah perilakunya: timer + follow-up tetap ada.
  assert.match(tka, /sisaDetik/);
  assert.match(tka, /mulaiFollowUp/);
});

test("student nav is jenjang-aware and adult workbench has no question-bank or teacher-review tabs", () => {
  const shell = read("src/components/app-shell.tsx");
  const workbench = read("src/components/admin-workbench.tsx");
  // Navigasi murid membaca jenjang; tidak ada href /mapel yang di-hardcode di objek tautan.
  assert.match(shell, /readJenjang/);
  assert.match(shell, /latihanHref = jenjang === 6 \? "\/" : "\/mapel\/matematika"/);
  assert.doesNotMatch(shell, /\{ href: "\/mapel\/matematika"/);
  assert.doesNotMatch(shell, /RUANG BELAJAR KELAS 4/);
  assert.match(shell, /RUANG BELAJAR KELAS \$\{jenjang\}/);
  // Workbench dewasa: tab Bank soal + Tinjauan guru dihapus; Soal yang ditandai tetap.
  assert.doesNotMatch(workbench, /"Bank soal"/);
  assert.doesNotMatch(workbench, /"Tinjauan guru"/);
  assert.doesNotMatch(workbench, /tab === "questions"/);
  assert.doesNotMatch(workbench, /tab === "review"/);
  assert.doesNotMatch(workbench, /id: "questions"/);
  assert.doesNotMatch(workbench, /id: "review"/);
  assert.match(workbench, /useState<WorkTab>\("marked"\)/);
  assert.match(workbench, /"Soal yang ditandai"/);
  assert.match(workbench, /"admin\.questions\.list"/);
});
