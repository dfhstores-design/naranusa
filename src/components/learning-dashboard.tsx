"use client";

import { useEffect, useState } from "react";
import { ArrowRight, BookOpen, Calculator, Clock3, Flame, Globe2, Heart, Languages, Lock, Monitor, MoonStar, Music, NotebookPen, Volleyball } from "lucide-react";
import Link from "next/link";
import AppShell, { useSessionUser } from "@/components/app-shell";
import { CharacterImage } from "@/components/character-art";
import { gasAction, isGasStaging, PublicSubject, ProgressRow, readGasStagingFromUrl } from "@/lib/api";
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
  const [gasStaging, setGasStagingState] = useState(false);

  useEffect(() => {
    readGasStagingFromUrl();
    setGasStagingState(isGasStaging());
    let active = true;
    const token = readSessionToken();
    if (!token) return;
    Promise.all([
      getSubjectsCached(token),
      gasAction<ProgressResponse>("progress.get", { token }),
    ]).then(([subjects, progressResult]) => {
      if (!active) return;
      setCatalog(subjects);
      setProgress(progressResult.progress);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Belum bisa memuat data belajar.");
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!user?.username) return;
    setJenjang(readJenjang(user.username));
    setJenjangBaru(readJenjangBaru(user.username));
  }, [user?.username]);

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

  return <div className="student-alignment student-home home-approved">
    <header className="home-approved-greeting">
      <CharacterImage character={user?.karakter || "nara"} variant="face" size={56} className="greeting-avatar" alt={`Avatar ${user?.karakter || "Nara"}`} />
      <div className="greeting-copy">
        <h2>Halo, {displayName}!</h2>
        <p>Mau belajar apa hari ini?</p>
      </div>
      <button type="button" className="jenjang-pill" aria-expanded={pickerOpen} aria-label="Ganti kelas" onClick={() => setPickerOpen((v) => !v)}>{jenjangLabel(jenjang)} ▾</button>
    </header>

    {pickerOpen && <JenjangPicker username={user?.username} value={jenjang} onChange={pilihJenjang} />}
    {jenjangBaru !== null && <KartuJenjangBaru jenjang={jenjangBaru} onCoba={() => tutupKartuBaru(true)} onNanti={() => tutupKartuBaru(false)} />}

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
            <h3>Simulasi TKA<span className="home-new-badge" aria-label="Uji coba">Uji coba</span></h3>
          </div>
          <p className="kelas6-sim-desc">Latihan ujian seperti aslinya: 30 soal, 75 menit.</p>
          <div className="kelas6-sim-meta">
            <span><Clock3 size={15} aria-hidden="true" /> 75 menit</span>
            <span aria-hidden="true">·</span>
            <span>30 soal</span>
          </div>
        </div>
        <div className="kelas6-sim-actions">
          {gasStaging
            ? <Link className="button primary kelas6-sim-button" href="/tka?mapel=mtk">Matematika <ArrowRight size={18} /></Link>
            : <span className="kelas6-sim-button disabled" aria-disabled="true"><Lock size={16} aria-hidden="true" /> Matematika</span>}
          {gasStaging
            ? <Link className="button primary kelas6-sim-button" href="/tka?mapel=bi">Bahasa Indonesia <ArrowRight size={18} /></Link>
            : <span className="kelas6-sim-button disabled" aria-disabled="true"><Lock size={16} aria-hidden="true" /> Bahasa Indonesia</span>}
        </div>
        {!gasStaging && <p className="kelas6-sim-note">Simulasi TKA masih uji coba — buka lewat tautan pilot dari guru.</p>}
      </div>

      <div className="kelas6-card kelas6-card-muted">
        <div className="kelas6-card-head">
          <div className="kelas6-card-heading">
            <span className="kelas6-icon muted" aria-hidden="true"><BookOpen size={26} strokeWidth={2.25} /></span>
            <h3>Latihan biasa<span className="home-new-badge muted" aria-label="Segera">Segera</span></h3>
          </div>
          <p className="kelas6-sim-desc">Latihan per bab untuk 9 mata pelajaran.</p>
        </div>
        <div className="kelas6-sim-actions">
          <span className="kelas6-sim-button disabled" aria-disabled="true"><Lock size={16} aria-hidden="true" /> Latihan per bab</span>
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
