"use client";

import { useEffect, useState } from "react";
import { ArrowRight, BookOpen, Calculator, Clock3, Flame, Globe2, Heart, Languages, Lock, Monitor, MoonStar, Music, NotebookPen, Volleyball } from "lucide-react";
import Link from "next/link";
import AppShell, { useSessionUser } from "@/components/app-shell";
import { CharacterImage } from "@/components/character-art";
import { gasAction, PublicSubject, ProgressRow } from "@/lib/api";
import { streakFrom } from "@/lib/progress-summary";
import { readSessionToken } from "@/lib/session";
import { subjects as subjectInfo, topics as staticTopics } from "@/content/curriculum";
import { getSubjectsCached } from "@/lib/catalog-cache";
import { readJenjang, saveJenjang, readJenjangBaru, tandaiJenjangDilihat, jenjangLabel } from "@/lib/jenjang";
import { JenjangPicker, KartuJenjangBaru } from "@/components/jenjang-picker";
import "@/components/student-alignment.css";
import "@/components/mockup.css";
import "@/components/home-approved.css";
import "@/components/tka.css";

type ProgressResponse = { ok: true; progress: ProgressRow[] };

type LanggananEntry = {
  jenjang: string;
  status: string;
  premium: boolean;
  via?: string;
  tka: boolean;
  dalam_tenggang: boolean;
  peringatan?: string | null;
  trial_tersisa_hari?: number;
  habis_pada?: string | null;
};
type LanggananResponse = { ok: boolean; username?: string; langganan: LanggananEntry[]; switch?: { custom?: boolean; uts?: boolean; uas?: boolean; tka?: boolean } };

const subjectIcons = {
  matematika: Calculator,
  "bahasa-indonesia": BookOpen,
  ipas: Globe2,
  "pendidikan-pancasila": Heart,
  "teknologi-informasi-komunikasi": Monitor,
  "pendidikan-agama-islam": MoonStar,
  pjok: Volleyball,
  seni: Music,
  "bahasa-inggris": Languages,
};

export default function LearningDashboard() {
  return <AppShell audience="student" title="Beranda"><DashboardContent /></AppShell>;
}

function DashboardContent() {
  const user = useSessionUser();
  const [catalog, setCatalog] = useState<PublicSubject[]>([]);
  const [progress, setProgress] = useState<ProgressRow[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [jenjang, setJenjang] = useState(4);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [jenjangBaru, setJenjangBaru] = useState<number | null>(null);
  const [langganan, setLangganan] = useState<LanggananEntry[]>([]);
  const [switchFitur, setSwitchFitur] = useState<{ custom?: boolean; uts?: boolean; uas?: boolean; tka?: boolean }>({});

  useEffect(() => {
    let active = true;
    const token = readSessionToken();
    if (!token) return;
    Promise.all([
      getSubjectsCached(token),
      gasAction<ProgressResponse>("progress.get", { token }),
      gasAction<LanggananResponse>("langganan.status", { token }).catch(() => null),
    ]).then(([subjects, progressResult, langgananResult]) => {
      if (!active) return;
      setCatalog(subjects);
      setProgress(progressResult.progress);
      if (langgananResult?.ok) {
        setLangganan(langgananResult.langganan);
        setSwitchFitur(langgananResult.switch || {});
      }
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Belum bisa memuat data belajar.");
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  const jenjangKunci = user?.jenjang ? Number(user.jenjang.replace("K", "")) || null : null;
  const jenjangTerbuka = user?.jenjang_terbuka?.length
    ? user.jenjang_terbuka.map((j) => Number(j.replace("K", ""))).filter(Boolean)
    : jenjangKunci
      ? [jenjangKunci]
      : null;

  useEffect(() => {
    if (!user?.username) return;
    if (jenjangKunci) {
      saveJenjang(user.username, jenjangKunci);
      setJenjang(jenjangKunci);
    } else {
      setJenjang(readJenjang(user.username));
    }
    setJenjangBaru(jenjangKunci ? null : readJenjangBaru(user.username));
  }, [user?.username, jenjangKunci]);

  function pilihJenjang(n: number) {
    saveJenjang(user?.username, n);
    setJenjang(n);
    setPickerOpen(false);
  }

  function tutupKartuBaru(coba: boolean) {
    if (coba && jenjangBaru !== null) pilihJenjang(jenjangBaru);
    if (jenjangBaru !== null) tandaiJenjangDilihat(user?.username, jenjangBaru);
    setJenjangBaru(null);
  }

  const streak = streakFrom(progress);
  const displayName = user?.nama_tampilan?.trim() || user?.username || "Teman";

  const isKelas6 = jenjang === 6;
  const langgananEntry = langganan.find((item) => item.jenjang === (isKelas6 ? "K6" : "K4")) || null;
  const langgananK6 = langganan.find((item) => item.jenjang === "K6") || null;
  const tkaTerkunciK6 = !!switchFitur.tka && !!langgananK6 && !langgananK6.tka && langgananK6.status === "habis";
  const trialTersediaK6 = !!langgananK6 && !langgananK6.premium && langgananK6.status === "gratis";
  const adaSwitchAktif = !!(switchFitur.custom || switchFitur.uts || switchFitur.uas || switchFitur.tka);
  const bannerText = adaSwitchAktif && langgananEntry
    ? langgananEntry.dalam_tenggang
      ? (langgananEntry.peringatan || "")
      : langgananEntry.status === "trial"
        ? `Trial Kelas ${jenjang}: sisa ${langgananEntry.trial_tersisa_hari ?? 0} hari. Fitur berbayar terbuka selama trial.`
        : ""
    : "";

  return <div className="student-alignment student-home home-approved">
    <header className="home-approved-greeting">
      <CharacterImage character={user?.karakter || "nara"} variant="face" size={56} className="greeting-avatar" alt={`Avatar ${user?.karakter || "Nara"}`} />
      <div className="greeting-copy">
        <h2>Halo, {displayName}!</h2>
        <p>Mau belajar apa hari ini?</p>
      </div>
      <button type="button" className="jenjang-pill" aria-expanded={pickerOpen} aria-label="Ganti kelas" onClick={() => setPickerOpen((v) => !v)}>{jenjangLabel(jenjang)} ▾</button>
    </header>

    {pickerOpen && <JenjangPicker username={user?.username} value={jenjang} onChange={pilihJenjang} terbuka={jenjangTerbuka} />}
    {jenjangBaru !== null && <KartuJenjangBaru jenjang={jenjangBaru} onCoba={() => tutupKartuBaru(true)} onNanti={() => tutupKartuBaru(false)} />}
    {bannerText && <div className="notice" role="status">{bannerText}</div>}

    <section className="home-streak-card" aria-label={`Streak ${streak} hari`}>
      <Flame className="home-streak-icon" size={31} fill="currentColor" aria-hidden="true" />
      <div>
        <h3>Streak {busy ? "…" : streak} hari!</h3>
        <p>Terus pertahankan, kamu hebat!</p>
      </div>
    </section>

    {error && <div className="notice" role="status">{error}</div>}

    {isKelas6 ? <section className="home-subject-section" aria-labelledby="home-kelas6-heading">
      <div className="section-heading"><h2 id="home-kelas6-heading">Kelas 6 — Persiapan TKA</h2></div>

      <div className="kelas6-card">
        <div className="kelas6-card-head">
          <div className="kelas6-card-heading">
            <span className="kelas6-icon" aria-hidden="true"><NotebookPen size={26} strokeWidth={2.25} /></span>
            <h3>Simulasi TKA<span className="home-new-badge" aria-label="Uji coba">Uji coba</span>{switchFitur.tka && trialTersediaK6 && <span className="home-new-badge">Trial 7 hari</span>}</h3>
          </div>
          <p className="kelas6-sim-desc">Latihan ujian seperti aslinya: 30 soal, 75 menit.</p>
          <div className="kelas6-sim-meta">
            <span><Clock3 size={15} aria-hidden="true" /> 75 menit</span>
            <span aria-hidden="true">·</span>
            <span>30 soal</span>
          </div>
        </div>
        <div className="kelas6-sim-actions">
          {tkaTerkunciK6 ? (
            <>
              <Link className="button primary kelas6-sim-button" href="/tka?mapel=mtk" onClick={(e) => e.preventDefault()} style={{ opacity: 0.55, filter: "grayscale(0.6)" }}>Matematika <Lock size={18} /></Link>
              <Link className="button primary kelas6-sim-button" href="/tka?mapel=bi" onClick={(e) => e.preventDefault()} style={{ opacity: 0.55, filter: "grayscale(0.6)" }}>Bahasa Indonesia <Lock size={18} /></Link>
            </>
          ) : (
            <>
              <Link className="button primary kelas6-sim-button" href="/tka?mapel=mtk">Matematika <ArrowRight size={18} /></Link>
              <Link className="button primary kelas6-sim-button" href="/tka?mapel=bi">Bahasa Indonesia <ArrowRight size={18} /></Link>
            </>
          )}
        </div>
        {tkaTerkunciK6 && <p className="kelas6-note" role="status">Fitur ini berbayar. Minta wali untuk berlangganan, ya.</p>}
      </div>

      <div className="kelas6-card">
        <div className="kelas6-card-head">
          <div className="kelas6-card-heading">
            <span className="kelas6-icon" aria-hidden="true"><BookOpen size={26} strokeWidth={2.25} /></span>
            <h3>Latihan biasa</h3>
          </div>
          <p className="kelas6-sim-desc">Latihan per bab &amp; ujian — semua mata pelajaran Kelas 6.</p>
        </div>
        <div className="kelas6-sim-actions">
          <Link className="button primary kelas6-sim-button" href="/latihan?mapel=mtk">Matematika <ArrowRight size={18} /></Link>
          <Link className="button primary kelas6-sim-button" href="/latihan?mapel=bi">Bahasa Indonesia <ArrowRight size={18} /></Link>
          <Link className="button primary kelas6-sim-button" href="/latihan?mapel=ipas">IPAS <ArrowRight size={18} /></Link>
          <Link className="button primary kelas6-sim-button" href="/latihan?mapel=pp">Pendidikan Pancasila <ArrowRight size={18} /></Link>
          <Link className="button primary kelas6-sim-button" href="/latihan?mapel=inggris">Bahasa Inggris <ArrowRight size={18} /></Link>
          <Link className="button primary kelas6-sim-button" href="/latihan?mapel=pai">Pendidikan Agama Islam <ArrowRight size={18} /></Link>
          <Link className="button primary kelas6-sim-button" href="/latihan?mapel=pjok">PJOK <ArrowRight size={18} /></Link>
        </div>
      </div>

      <p className="kelas6-note">Kelas 6 masih uji coba. Kalau ada soal yang aneh atau salah, beri tahu guru, ya.</p>
    </section> : <section className="home-subject-section" aria-labelledby="home-subject-heading">
      <div className="section-heading"><h2 id="home-subject-heading">Pilih Mata Pelajaran</h2></div>
      <div className="home-subject-list">
        {subjectInfo.map((info) => {
          const subject = catalog.find((item) => item.id === info.id);
          const topicCount = staticTopics.filter((t) => t.subjectId === info.id).length;
          const questionCount = subject?.soalTersedia;
          const newSubject = info.id === "teknologi-informasi-komunikasi" || info.id === "pendidikan-agama-islam" || info.id === "pjok" || info.id === "seni" || info.id === "bahasa-inggris";
          const Icon = subjectIcons[info.id];
          const name = subject?.name || info.name;
          const meta = busy ? "Memuat…" : subject ? `${topicCount} bab · ${questionCount} soal` : "Jumlah soal belum tersedia";
          return <Link key={info.id} href={`/mapel/${info.id}`} className={`home-subject-card${newSubject ? " home-subject-card-new" : ""}`} style={{ "--subject-color": info.color } as React.CSSProperties} aria-label={`${name}${newSubject ? " Baru" : ""} ${meta}`}>
            <span className="home-subject-icon" aria-hidden="true"><Icon size={25} strokeWidth={2.25} /></span>
            <span className="home-subject-copy">
              <span className="home-subject-title">{name}{newSubject && <span className="home-new-badge">Baru</span>}</span>
              <span className="home-subject-meta">{meta}</span>
            </span>
            <ArrowRight className="home-subject-arrow" size={21} aria-hidden="true" />
          </Link>;
        })}
      </div>
    </section>}

    <footer className="home-footer">
      <Link className="home-footer-link" href="/tentang">Tentang NaraNusa</Link>
      <span aria-hidden="true">·</span>
      <a className="home-footer-link" href="https://sociabuzz.com/andri_ndi/tribe" target="_blank" rel="noreferrer">Dukung NaraNusa</a>
    </footer>
  </div>;
}
