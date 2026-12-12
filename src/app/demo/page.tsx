"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  BookOpen,
  Check,
  Flame,
  Lock,
  RotateCcw,
  Sparkles,
  Trophy,
  UserRound,
  X,
} from "lucide-react";
import "@fontsource-variable/nunito";
import { CharacterArt } from "@/components/character-art";
import { topics as topikK4 } from "@/content/curriculum";
import { gasAction } from "@/lib/api";
import {
  demoJawabanTampil,
  demoKunciTampil,
  demoLabelMode,
  demoMapelList,
  demoNamaMapel,
  demoSudahDijawab,
  deteksiKategoriDemo,
  nilaiDemo,
  type DemoHasil,
  type DemoJenjang,
  type DemoMode,
  type DemoSetInfo,
  type DemoSoal,
} from "@/lib/demo";
import "./demo.css";

type KatalogResponse = { ok: true; sets: DemoSetInfo[] };
type SetResponse = { ok: true; jenjang: DemoJenjang; mode: DemoMode; mapel: string; soal: DemoSoal[] };

type Layar = "pilih" | "kerjakan" | "hasil";

const MODE_LIST: { id: DemoMode; label: string; keterangan: string }[] = [
  { id: "mapel", label: "Latihan per mapel", keterangan: "5 soal contoh tiap mata pelajaran" },
  { id: "uts", label: "UTS", keterangan: "5 soal contoh ujian tengah semester" },
  { id: "uas", label: "UAS", keterangan: "5 soal contoh ujian akhir semester" },
  { id: "tka", label: "TKA", keterangan: "5 soal contoh Tes Kemampuan Akademik" },
];

export default function DemoPage() {
  const [layar, setLayar] = useState<Layar>("pilih");
  const [jenjang, setJenjang] = useState<DemoJenjang>("K4");
  const [mode, setMode] = useState<DemoMode>("mapel");
  const [katalog, setKatalog] = useState<DemoSetInfo[] | null>(null);
  const [katalogGagal, setKatalogGagal] = useState(false);
  const [mapelDipilih, setMapelDipilih] = useState("");
  const [soalList, setSoalList] = useState<DemoSoal[]>([]);
  const [jawaban, setJawaban] = useState<Record<string, unknown>>({});
  const [indeks, setIndeks] = useState(0);
  const [hasil, setHasil] = useState<DemoHasil | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [pesan, setPesan] = useState("");
  const [peringatanKosong, setPeringatanKosong] = useState(false);

  useEffect(() => {
    let aktif = true;
    gasAction<KatalogResponse>("demo.katalog")
      .then((r) => {
        if (aktif) setKatalog(r.sets);
      })
      .catch(() => {
        if (aktif) setKatalogGagal(true);
      });
    return () => {
      aktif = false;
    };
  }, []);

  const modeTersedia = MODE_LIST.filter((m) => jenjang === "K6" || m.id !== "tka");
  const mapelList = demoMapelList(jenjang, mode);

  const setTersedia = useMemo(() => {
    if (!katalog) return null;
    return new Set(katalog.filter((s) => s.jumlah >= 5).map((s) => `${s.jenjang}|${s.mode}|${s.mapel}`));
  }, [katalog]);

  function gantiJenjang(j: DemoJenjang) {
    setJenjang(j);
    if (j === "K4" && mode === "tka") setMode("mapel");
    setPesan("");
  }

  async function mulai(mapel: string) {
    setSibuk(true);
    setPesan("");
    try {
      const r = await gasAction<SetResponse>("demo.getSet", { jenjang, mode, mapel });
      if (!r.soal?.length) throw new Error("Set demo ini belum tersedia. Coba pilihan lain, ya.");
      setMapelDipilih(mapel);
      setSoalList(r.soal);
      setJawaban({});
      setIndeks(0);
      setHasil(null);
      setPeringatanKosong(false);
      setLayar("kerjakan");
      window.scrollTo({ top: 0 });
    } catch (error) {
      setPesan(error instanceof Error ? error.message : "Set demo belum bisa dimuat. Coba lagi.");
    } finally {
      setSibuk(false);
    }
  }

  function kumpulkan() {
    const belum = soalList.filter((s) => !demoSudahDijawab(s, jawaban[s.id])).length;
    if (belum > 0 && !peringatanKosong) {
      setPeringatanKosong(true);
      return;
    }
    setHasil(nilaiDemo(soalList, jawaban));
    setLayar("hasil");
    window.scrollTo({ top: 0 });
  }

  function ulangi() {
    setJawaban({});
    setIndeks(0);
    setHasil(null);
    setPeringatanKosong(false);
    setLayar("kerjakan");
    window.scrollTo({ top: 0 });
  }

  const judulSet = `${jenjang === "K4" ? "Kelas 4" : "Kelas 6"} · ${demoLabelMode(mode)} · ${demoNamaMapel(jenjang, mapelDipilih)}`;

  return (
    <main className="demo-page">
      <header className="demo-header">
        <Link href="/masuk/" className="brand-link">
          <span className="brand-mark" aria-hidden="true">
            <Image src="/naranusa/icon.svg" alt="" aria-hidden="true" width={44} height={44} />
          </span>
          <span>
            <strong>
              Nara<span>Nusa</span>
            </strong>
            <small>jelajah ilmu, seru!</small>
          </span>
        </Link>
        <span className="demo-badge">
          <Sparkles size={15} aria-hidden="true" /> Mode demo
        </span>
      </header>

      {layar === "pilih" && (
        <>
          <section className="demo-hero">
            <div className="demo-hero-copy">
              <h1>Coba dulu, tanpa login!</h1>
              <p>
                Kerjakan 5 soal contoh, lihat nilainya, dan baca pembahasannya. Jawabanmu hanya di HP ini —
                tidak dikirim ke mana pun dan tidak perlu akun.
              </p>
            </div>
            <div className="demo-hero-art" aria-hidden="true">
              <CharacterArt character="nara" alt="" />
              <CharacterArt character="nusa" alt="" />
            </div>
          </section>

          <section className="demo-card" aria-labelledby="demo-jenjang">
            <h2 id="demo-jenjang">1. Pilih kelas</h2>
            <div className="demo-pilihan-dua" role="radiogroup" aria-label="Pilih kelas">
              {(["K4", "K6"] as DemoJenjang[]).map((j) => (
                <button
                  key={j}
                  type="button"
                  role="radio"
                  aria-checked={jenjang === j}
                  className={`demo-pilihan${jenjang === j ? " selected" : ""}`}
                  onClick={() => gantiJenjang(j)}
                >
                  <strong>{j === "K4" ? "Kelas 4" : "Kelas 6"}</strong>
                  <small>{j === "K4" ? "9 mata pelajaran" : "7 mapel + persiapan TKA"}</small>
                </button>
              ))}
            </div>

            <h2>2. Pilih jenis latihan</h2>
            <div className="demo-chip-list" role="radiogroup" aria-label="Pilih jenis latihan">
              {modeTersedia.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={mode === m.id}
                  className={`demo-chip${mode === m.id ? " selected" : ""}`}
                  onClick={() => {
                    setMode(m.id);
                    setPesan("");
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className="demo-keterangan">{MODE_LIST.find((m) => m.id === mode)?.keterangan}.</p>

            <h2>3. Pilih mata pelajaran</h2>
            {katalog === null && !katalogGagal && <p className="demo-keterangan">Memuat set demo…</p>}
            {katalogGagal && (
              <p className="notice" role="alert">
                Set demo belum bisa dimuat. Periksa internet, lalu muat ulang halaman ini.
              </p>
            )}
            <div className="demo-mapel-grid">
              {mapelList.map((m) => {
                const tersedia = setTersedia === null || setTersedia.has(`${jenjang}|${mode}|${m.id}`);
                return (
                  <button
                    key={m.id}
                    type="button"
                    className="demo-mapel"
                    disabled={sibuk || !tersedia}
                    onClick={() => mulai(m.id)}
                  >
                    <BookOpen size={19} aria-hidden="true" />
                    <span>
                      <strong>{m.nama}</strong>
                      <small>{tersedia ? "5 soal contoh" : "Belum tersedia"}</small>
                    </span>
                    <ArrowRight size={18} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            {pesan && (
              <p className="notice" role="alert">
                {pesan}
              </p>
            )}
          </section>

          <section className="demo-contoh-grid" aria-label="Contoh tampilan aplikasi">
            <article className="demo-card demo-contoh">
              <div className="demo-contoh-head">
                <h2>Progresku</h2>
                <span className="demo-label-contoh">Contoh</span>
              </div>
              <div className="demo-streak">
                <Flame size={26} aria-hidden="true" />
                <div>
                  <strong>Streak 5 hari!</strong>
                  <small>42 soal dikerjakan · 78% benar</small>
                </div>
              </div>
              {[
                ["Matematika", 82],
                ["Bahasa Indonesia", 74],
                ["IPAS", 68],
              ].map(([nama, persen]) => (
                <div className="demo-progress-row" key={nama as string}>
                  <span>{nama}</span>
                  <div className="demo-progress-bar" aria-hidden="true">
                    <i style={{ width: `${persen}%` }} />
                  </div>
                  <strong>{persen}%</strong>
                </div>
              ))}
              <p className="demo-keterangan">Setelah daftar, progres anakmu tercatat seperti ini.</p>
            </article>

            <article className="demo-card demo-contoh">
              <div className="demo-contoh-head">
                <h2>Profilku</h2>
                <span className="demo-label-contoh">Contoh</span>
              </div>
              <div className="demo-profil">
                <CharacterArt character="nara" alt="" />
                <div>
                  <strong>Nara (contoh)</strong>
                  <small>{jenjang === "K4" ? "Kelas 4" : "Kelas 6"} · karakter Nara</small>
                  <small>Nama tampil bisa diganti anakmu sendiri.</small>
                </div>
              </div>
              <p className="demo-keterangan">
                <UserRound size={15} aria-hidden="true" /> Wali membuatkan akun anak, anak masuk dengan username
                dan kata sandinya sendiri.
              </p>
            </article>
          </section>

          <section className="demo-card demo-terkunci">
            <Lock size={22} aria-hidden="true" />
            <div>
              <h2>Latihan lengkap setelah daftar</h2>
              <p>
                Bank soal lengkap, latihan custom per bab, UTS/UAS dan TKA penuh, serta progres yang tersimpan —
                tersedia setelah wali mendaftar. Latihan utama tetap gratis.
              </p>
              <div className="demo-cta-row">
                <Link href="/daftar/" className="button primary">
                  Daftar sebagai wali <ArrowRight size={18} aria-hidden="true" />
                </Link>
                <Link href="/masuk/" className="button secondary">
                  Sudah punya akun? Masuk
                </Link>
              </div>
            </div>
          </section>
        </>
      )}

      {layar === "kerjakan" && soalList[indeks] && (
        <section className="demo-card demo-soal-card" aria-labelledby="demo-soal-judul">
          <div className="demo-soal-head">
            <button type="button" className="demo-kembali" onClick={() => setLayar("pilih")}>
              <ArrowLeft size={17} aria-hidden="true" /> Pilih set lain
            </button>
            <span className="demo-badge">{judulSet}</span>
          </div>
          <div className="demo-progress" aria-hidden="true">
            <i style={{ width: `${((indeks + 1) / soalList.length) * 100}%` }} />
          </div>
          <p className="demo-keterangan" id="demo-soal-judul">
            Soal {indeks + 1} dari {soalList.length}
            {soalList[indeks].konteks ? ` · ${topikK4.find((t) => t.id === soalList[indeks].konteks)?.title ?? soalList[indeks].konteks}` : ""}
          </p>

          <SoalDemo
            soal={soalList[indeks]}
            jawaban={jawaban[soalList[indeks].id]}
            onJawab={(nilai) => {
              setJawaban((prev) => ({ ...prev, [soalList[indeks].id]: nilai }));
              setPeringatanKosong(false);
            }}
          />

          {peringatanKosong && (
            <p className="notice" role="alert">
              Masih ada soal yang belum dijawab. Ketuk “Kumpulkan jawaban” sekali lagi kalau tetap mau
              mengumpulkan, atau jawab dulu soal yang kosong.
            </p>
          )}

          <div className="demo-nav">
            <button
              type="button"
              className="button secondary"
              disabled={indeks === 0}
              onClick={() => setIndeks((i) => Math.max(0, i - 1))}
            >
              <ArrowLeft size={18} aria-hidden="true" /> Sebelumnya
            </button>
            {indeks < soalList.length - 1 ? (
              <button type="button" className="button primary" onClick={() => setIndeks((i) => i + 1)}>
                Lanjut <ArrowRight size={18} aria-hidden="true" />
              </button>
            ) : (
              <button type="button" className="button primary" onClick={kumpulkan}>
                <BadgeCheck size={18} aria-hidden="true" /> Kumpulkan jawaban
              </button>
            )}
          </div>
          <p className="demo-keterangan demo-tengah">
            {soalList.filter((s) => demoSudahDijawab(s, jawaban[s.id])).length} dari {soalList.length} soal sudah
            dijawab · nilai dihitung di HP ini
          </p>
        </section>
      )}

      {layar === "hasil" && hasil && (
        <>
          <section className="demo-card demo-hasil" aria-labelledby="demo-hasil-judul">
            <Trophy size={40} aria-hidden="true" />
            <h1 id="demo-hasil-judul">Skor kamu {hasil.skor}</h1>
            <p>
              Benar {hasil.benar} dari {hasil.total} soal · {judulSet}
            </p>
            <div className="demo-cta-row demo-tengah-row">
              <button type="button" className="button primary" onClick={ulangi}>
                <RotateCcw size={18} aria-hidden="true" /> Ulangi set ini
              </button>
              <button type="button" className="button secondary" onClick={() => setLayar("pilih")}>
                Pilih set lain
              </button>
            </div>
          </section>

          <section className="demo-card" aria-labelledby="demo-bahas-judul">
            <h2 id="demo-bahas-judul">Bahas soal</h2>
            {soalList.map((soal, i) => {
              const benar = hasil.perSoal[i]?.benar;
              return (
                <article key={soal.id} className={`demo-bahas${benar ? " benar" : " salah"}`}>
                  <div className="demo-bahas-head">
                    <strong>Soal {i + 1}</strong>
                    <span className={benar ? "demo-benar" : "demo-salah"}>
                      {benar ? <Check size={16} aria-hidden="true" /> : <X size={16} aria-hidden="true" />}
                      {benar ? "Benar" : "Belum tepat"}
                    </span>
                  </div>
                  {soal.stimulus && <p className="demo-stimulus">{soal.stimulus.isi}</p>}
                  <p className="demo-pertanyaan">{soal.pertanyaan}</p>
                  <p>
                    <strong>Jawabanmu:</strong> {demoJawabanTampil(soal, jawaban[soal.id])}
                  </p>
                  <p>
                    <strong>Jawaban benar:</strong> {demoKunciTampil(soal)}
                  </p>
                  <p className="demo-pembahasan">{soal.pembahasan}</p>
                </article>
              );
            })}
          </section>

          <section className="demo-card demo-terkunci">
            <Sparkles size={22} aria-hidden="true" />
            <div>
              <h2>Mau lanjut belajar beneran?</h2>
              <p>
                Daftar sebagai wali, buatkan akun untuk anakmu, dan progresnya akan tersimpan. Latihan utama
                gratis.
              </p>
              <div className="demo-cta-row">
                <Link href="/daftar/" className="button primary">
                  Daftar sebagai wali <ArrowRight size={18} aria-hidden="true" />
                </Link>
                <Link href="/masuk/" className="button secondary">
                  Sudah punya akun? Masuk
                </Link>
              </div>
            </div>
          </section>
        </>
      )}

      <footer className="demo-footer">
        <Link href="/tentang/">Tentang NaraNusa</Link> · <Link href="/privasi/">Kebijakan Privasi</Link> ·{" "}
        <Link href="/syarat/">Syarat dan Ketentuan</Link>
      </footer>
    </main>
  );
}

function SoalDemo({
  soal,
  jawaban,
  onJawab,
}: {
  soal: DemoSoal;
  jawaban: unknown;
  onJawab: (nilai: unknown) => void;
}) {
  return (
    <div>
      {soal.stimulus && (
        <div className="demo-stimulus-box">
          <span>{soal.stimulus.jenis === "teks" ? "Bacaan" : "Data"}</span>
          <p>{soal.stimulus.isi}</p>
        </div>
      )}
      <p className="demo-pertanyaan besar">{soal.pertanyaan}</p>

      {soal.tipe === "pg" && (
        <div className="demo-opsi-list" role="radiogroup" aria-label="Pilih satu jawaban">
          {soal.opsi.map((teks, i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={jawaban === i}
              className={`demo-opsi${jawaban === i ? " selected" : ""}`}
              onClick={() => onJawab(i)}
            >
              <span className="demo-huruf">{["A", "B", "C", "D"][i]}</span>
              <span>{teks}</span>
              {jawaban === i && <Check size={19} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}

      {soal.tipe === "mcma" && (
        <>
          <p className="demo-keterangan">Jawaban benar lebih dari satu. Pilih semua yang benar.</p>
          <div className="demo-opsi-list" role="group" aria-label="Pilih satu atau lebih jawaban">
            {soal.opsi.map((teks, i) => {
              const arr = Array.isArray(jawaban) ? (jawaban as number[]) : [];
              const dipilih = arr.includes(i);
              return (
                <button
                  key={i}
                  type="button"
                  role="checkbox"
                  aria-checked={dipilih}
                  className={`demo-opsi${dipilih ? " selected" : ""}`}
                  onClick={() => onJawab(dipilih ? arr.filter((x) => x !== i) : [...arr, i])}
                >
                  <span className="demo-kotak" aria-hidden="true">
                    {dipilih && <Check size={14} />}
                  </span>
                  <span>{teks}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {soal.tipe === "isian" && (
        <div className="demo-isian">
          <label htmlFor={`demo-isian-${soal.id}`}>Tulis jawabanmu</label>
          <input
            id={`demo-isian-${soal.id}`}
            type="text"
            maxLength={200}
            placeholder="Tulis jawabanmu di sini"
            value={typeof jawaban === "string" ? jawaban : ""}
            onChange={(e) => onJawab(e.target.value)}
            autoComplete="off"
          />
        </div>
      )}

      {soal.tipe === "kategori" &&
        (() => {
          const { labels, pernyataan } = deteksiKategoriDemo(soal.opsi);
          const arr = Array.isArray(jawaban) ? (jawaban as string[]) : ["", "", ""];
          return (
            <div role="group" aria-label="Tentukan untuk setiap pernyataan">
              {pernyataan.map((teks, baris) => (
                <div className="demo-kategori-row" key={baris}>
                  <p>{teks}</p>
                  <div className="demo-kategori-pair" role="radiogroup" aria-label={`Pernyataan ${baris + 1}`}>
                    {labels.map((label) => (
                      <button
                        key={label}
                        type="button"
                        role="radio"
                        aria-checked={arr[baris] === label}
                        className={`demo-kategori-btn${arr[baris] === label ? " selected" : ""}`}
                        onClick={() => {
                          const next = [...arr];
                          next[baris] = label;
                          onJawab(next);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          );
        })()}
    </div>
  );
}
