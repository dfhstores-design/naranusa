// Mode demo tanpa login (Slice 6, 12 Des 2026).
// Set demo adalah salinan beku 5 soal per mapel/ujian/TKA yang dipilih acak
// lalu dikunci di tabel set_demo. Penilaian berjalan LOKAL di perangkat
// pengunjung: tidak ada jawaban yang dikirim ke server.

export type DemoJenjang = "K4" | "K6";
export type DemoMode = "mapel" | "uts" | "uas" | "tka";
export type DemoTipe = "pg" | "isian" | "mcma" | "kategori";

export type DemoSoal = {
  v: number;
  id: string;
  tipe: DemoTipe;
  pertanyaan: string;
  stimulus: { jenis: string; isi: string } | null;
  opsi: string[];
  // pg: indeks opsi benar; mcma: indeks[]; kategori: label per pernyataan;
  // isian: teks jawaban. Kunci hanya ada untuk set demo terkunci ini.
  kunci: number | number[] | string | string[];
  alternatif: string[];
  pembahasan: string;
  konteks: string;
};

export type DemoSetInfo = {
  jenjang: DemoJenjang;
  mode: DemoMode;
  mapel: string;
  jumlah: number;
};

export const DEMO_MAPEL_K4: { id: string; nama: string }[] = [
  { id: "matematika", nama: "Matematika" },
  { id: "bahasa-indonesia", nama: "Bahasa Indonesia" },
  { id: "ipas", nama: "IPAS" },
  { id: "pendidikan-pancasila", nama: "Pendidikan Pancasila" },
  { id: "teknologi-informasi-komunikasi", nama: "Informatika" },
  { id: "pendidikan-agama-islam", nama: "Pendidikan Agama Islam" },
  { id: "pjok", nama: "PJOK" },
  { id: "seni", nama: "Seni" },
  { id: "bahasa-inggris", nama: "Bahasa Inggris" },
];

export const DEMO_MAPEL_K6: { id: string; nama: string }[] = [
  { id: "mtk", nama: "Matematika" },
  { id: "bi", nama: "Bahasa Indonesia" },
  { id: "ipas", nama: "IPAS" },
  { id: "pp", nama: "Pendidikan Pancasila" },
  { id: "inggris", nama: "Bahasa Inggris" },
  { id: "pai", nama: "Pendidikan Agama Islam" },
  { id: "pjok", nama: "PJOK" },
];

export function demoMapelList(jenjang: DemoJenjang, mode: DemoMode): { id: string; nama: string }[] {
  if (jenjang === "K4") return DEMO_MAPEL_K4;
  if (mode === "tka") return DEMO_MAPEL_K6.filter((m) => m.id === "mtk" || m.id === "bi");
  return DEMO_MAPEL_K6;
}

export function demoNamaMapel(jenjang: DemoJenjang, mapel: string): string {
  const list = jenjang === "K4" ? DEMO_MAPEL_K4 : DEMO_MAPEL_K6;
  return list.find((m) => m.id === mapel)?.nama ?? mapel;
}

export function demoLabelMode(mode: DemoMode): string {
  if (mode === "mapel") return "Latihan per mapel";
  if (mode === "uts") return "UTS";
  if (mode === "uas") return "UAS";
  return "TKA";
}

// Normalisasi isian: sama persis dengan server (handlers/latihan.ts) agar
// penilaian lokal demo tidak berbeda dari penilaian aplikasi aslinya.
export function normalizeIsianDemo(s: string): string {
  if (typeof s !== "string") return "";
  const t = s.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return "";
  const fracMatch = t.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fracMatch) {
    const pemb = Number(fracMatch[1]);
    const peny = Number(fracMatch[2]);
    if (peny !== 0) return String(pemb / peny);
  }
  if (t.includes(",")) return t.replace(/\./g, "").replace(/,/g, ".");
  if (t.includes(".") && /^\d{1,3}(\.\d{3})+$/.test(t)) return t.replace(/\./g, "");
  return t;
}

function isianSama(a: string, b: string): boolean {
  if (!b) return false;
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na === nb;
  return a === b;
}

export function isianDemoBenar(jawaban: string, kunci: string, alternatif: string[]): boolean {
  const jaw = normalizeIsianDemo(jawaban);
  if (!jaw) return false;
  if (isianSama(jaw, normalizeIsianDemo(kunci))) return true;
  for (const alt of alternatif ?? []) {
    if (isianSama(jaw, normalizeIsianDemo(alt))) return true;
  }
  return false;
}

export function demoSoalBenar(soal: DemoSoal, jawaban: unknown): boolean {
  if (soal.tipe === "pg") {
    return typeof jawaban === "number" && jawaban === soal.kunci;
  }
  if (soal.tipe === "mcma") {
    if (!Array.isArray(jawaban) || !Array.isArray(soal.kunci)) return false;
    const pilih = [...new Set(jawaban.filter((j): j is number => typeof j === "number"))].sort((a, b) => a - b);
    const kunci = [...(soal.kunci as number[])].sort((a, b) => a - b);
    return pilih.length > 0 && pilih.length === kunci.length && pilih.every((v, i) => v === kunci[i]);
  }
  if (soal.tipe === "kategori") {
    if (!Array.isArray(jawaban) || !Array.isArray(soal.kunci)) return false;
    const kunci = soal.kunci as string[];
    return (
      jawaban.length === kunci.length &&
      kunci.every((k, i) => typeof jawaban[i] === "string" && (jawaban[i] as string).trim() === k.trim())
    );
  }
  // isian
  return typeof jawaban === "string" && isianDemoBenar(jawaban, String(soal.kunci), soal.alternatif ?? []);
}

export function demoSudahDijawab(soal: DemoSoal, jawaban: unknown): boolean {
  if (soal.tipe === "pg") return typeof jawaban === "number";
  if (soal.tipe === "mcma") return Array.isArray(jawaban) && jawaban.length > 0;
  if (soal.tipe === "kategori") {
    return Array.isArray(jawaban) && jawaban.length === 3 && jawaban.every((v) => typeof v === "string" && v.trim() !== "");
  }
  return typeof jawaban === "string" && jawaban.trim() !== "";
}

export type DemoHasil = {
  benar: number;
  total: number;
  skor: number;
  perSoal: { id: string; benar: boolean }[];
};

export function nilaiDemo(soalList: DemoSoal[], jawaban: Record<string, unknown>): DemoHasil {
  const perSoal = soalList.map((soal) => ({ id: soal.id, benar: demoSoalBenar(soal, jawaban[soal.id]) }));
  const benar = perSoal.filter((h) => h.benar).length;
  const total = soalList.length;
  return { benar, total, skor: total ? Math.round((benar / total) * 100) : 0, perSoal };
}

// Label tombol kategori + pembersihan awalan pernyataan.
// Sama dengan deteksiKategori di tka-screen.tsx.
export function deteksiKategoriDemo(opsi: string[]): { labels: [string, string]; pernyataan: string[] } {
  let pakaiSesuai = false;
  const pernyataan = opsi.map((raw) => {
    let text = raw.trim();
    const lower = text.toLowerCase();
    if (lower.includes("sesuai") && lower.includes("tidak sesuai")) pakaiSesuai = true;
    const patterns = [
      /^tentukan\s+sesuai\s+atau\s+tidak\s+sesuai\s*[:.\-]\s*/i,
      /^tentukan\s+benar\s+atau\s+salah\s*[:.\-]\s*/i,
      /^sesuai\s+atau\s+tidak\s+sesuai\s*[:.\-]\s*/i,
      /^benar\s+atau\s+salah\s*[:.\-]\s*/i,
      /^sesuai\s*\/\s*tidak\s+sesuai\s*[:.\-]\s*/i,
      /^benar\s*\/\s*salah\s*[:.\-]\s*/i,
      /^sesuai\s*[:.\-]\s*/i,
      /^benar\s*[:.\-]\s*/i,
    ];
    for (const pattern of patterns) {
      if (pattern.test(text)) {
        text = text.replace(pattern, "").trim();
        break;
      }
    }
    return text;
  });
  return { labels: pakaiSesuai ? ["Sesuai", "Tidak Sesuai"] : ["Benar", "Salah"], pernyataan };
}

const HURUF = ["A", "B", "C", "D", "E"];

export function demoKunciTampil(soal: DemoSoal): string {
  if (soal.tipe === "pg" && typeof soal.kunci === "number") {
    return `${HURUF[soal.kunci] ?? ""}. ${soal.opsi[soal.kunci] ?? ""}`.trim();
  }
  if (soal.tipe === "mcma" && Array.isArray(soal.kunci)) {
    return (soal.kunci as number[]).map((i) => `${HURUF[i] ?? ""}. ${soal.opsi[i] ?? ""}`.trim()).join("; ");
  }
  if (soal.tipe === "kategori" && Array.isArray(soal.kunci)) {
    return (soal.kunci as string[]).join(", ");
  }
  return String(soal.kunci);
}

export function demoJawabanTampil(soal: DemoSoal, jawaban: unknown): string {
  if (!demoSudahDijawab(soal, jawaban)) return "Tidak dijawab";
  if (soal.tipe === "pg" && typeof jawaban === "number") {
    return `${HURUF[jawaban] ?? ""}. ${soal.opsi[jawaban] ?? ""}`.trim();
  }
  if (soal.tipe === "mcma" && Array.isArray(jawaban)) {
    return (jawaban as number[]).slice().sort((a, b) => a - b).map((i) => `${HURUF[i] ?? ""}. ${soal.opsi[i] ?? ""}`.trim()).join("; ");
  }
  if (soal.tipe === "kategori" && Array.isArray(jawaban)) return (jawaban as string[]).join(", ");
  return String(jawaban);
}
