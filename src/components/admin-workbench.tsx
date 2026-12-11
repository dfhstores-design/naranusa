"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { ArrowUpRight, BookOpen, Check, ChartNoAxesColumn, Heart, Link2, ListFilter, LockKeyhole, Plus, Search, ShieldCheck, SlidersHorizontal, Trash2, Users, X } from "lucide-react";
import AppShell, { AppRole, useSessionUser } from "@/components/app-shell";
import { CharacterArt } from "@/components/character-art";
import { subjects, topics } from "@/content/curriculum";
import { ApiError, gasAction, ProgressRow } from "@/lib/api";
import { readSessionToken } from "@/lib/session";
import "./adult-alignment.css";

type AdminQuestion = {
  id: string; subjectId: string; topicId: string; type: string; stem: string; choices: string[];
  explanation: string; sourceIds: string[]; sourceLocator: string; cp_ref: string; atp_goal_id: string;
  difficulty: string; reviewStatus: string; learnerAvailability: string; version: number; [key: string]: unknown;
};
type FlagGroup = { questionId: string; topicId: string; jumlah: number; murid: string[] };
type GuardianLink = { pemegang: string; murid: string; peran_pemegang: string; dibuat_oleh: string; dibuat_pada: string };
type Account = { username: string; peran: string; gagal_beruntun: number; terkunci_sampai: string; dibuat_oleh: string; dibuat_pada: string };
type AuditRow = { waktu: string; pelaku: string; aksi: string; rincian: string };
type FeatureSwitches = { custom: boolean; uts: boolean; uas: boolean; tka: boolean };
type WorkTab = "marked" | "accounts" | "links" | "audit" | "progress" | "langganan";

export default function AdminWorkbench() {
  return <AppShell audience="adult" title="Workbench dewasa"><div className="adult-alignment"><WorkbenchContent /></div></AppShell>;
}

function WorkbenchContent() {
  const user = useSessionUser();
  const [tab, setTab] = useState<WorkTab>("marked");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [questionsList, setQuestionsList] = useState<AdminQuestion[]>([]);
  const [flagged, setFlagged] = useState<FlagGroup[]>([]);
  const [selectedFlag, setSelectedFlag] = useState<FlagGroup | null>(null);
  const [hiddenGroups, setHiddenGroups] = useState<Set<string>>(() => new Set());
  const [filterTopic, setFilterTopic] = useState("");
  const [filterSubject, setFilterSubject] = useState("");
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<AppRole>("murid");
  const [password, setPassword] = useState("");
  const [anakUsername, setAnakUsername] = useState("");
  const [anakPassword, setAnakPassword] = useState("");
  const [anakJenjang, setAnakJenjang] = useState("K4");
  const [anakNama, setAnakNama] = useState("");
  const [targetUsername, setTargetUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [links, setLinks] = useState<GuardianLink[]>([]);
  const [childProgress, setChildProgress] = useState<ProgressRow[]>([]);
  const [childUsername, setChildUsername] = useState("");
  const [loadedChild, setLoadedChild] = useState("");
  const [holder, setHolder] = useState("");
  const [student, setStudent] = useState("");
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [switchFitur, setSwitchFitur] = useState<FeatureSwitches | null>(null);

  const isOwner = user?.peran === "pemilik_admin";
  const displayedTabs = useMemo(() => {
    const list: { id: WorkTab; label: string; icon: typeof Heart }[] = [
      { id: "marked", label: "Soal yang ditandai", icon: Heart },
    ];
    if (user?.peran === "orang_tua") list.unshift({ id: "progress", label: "Progres anak", icon: ChartNoAxesColumn });
    list.push({ id: "accounts", label: isOwner ? "Akun & password" : "Akun anak", icon: Users });
    if (isOwner) list.push({ id: "links", label: "Wali–murid", icon: Link2 }, { id: "audit", label: "Jejak audit", icon: ShieldCheck }, { id: "langganan", label: "Langganan", icon: SlidersHorizontal });
    return list;
  }, [isOwner, user?.peran]);

  async function run<T extends { ok: true }>(action: string, data: Record<string, unknown> = {}): Promise<T> {
    const token = readSessionToken();
    if (!token) throw new ApiError("UNAUTHORIZED", "Sesi berakhir. Silakan masuk kembali.");
    return gasAction<T>(action, { token, ...data });
  }

  async function loadMarked() {
    const [marks, questions] = await Promise.all([
      run<{ ok: true; tandai: FlagGroup[] }>("tandai.list", filterTopic ? { topicId: filterTopic } : {}),
      run<{ ok: true; questions: AdminQuestion[] }>("admin.questions.list"),
    ]);
    setFlagged(marks.tandai);
    setQuestionsList(questions.questions);
  }

  async function loadAccounts() {
    const result = await run<{ ok: true; accounts: Account[] }>("admin.accounts.list");
    setAccounts(result.accounts);
  }
  async function loadLinks() {
    const result = await run<{ ok: true; wali: GuardianLink[] }>("admin.wali.list");
    setLinks(result.wali);
  }
  async function loadAudit() {
    const result = await run<{ ok: true; audit: AuditRow[] }>("admin.audit.list", { limit: 100 });
    setAudit(result.audit);
  }
  async function loadPengaturan() {
    const result = await run<{ ok: true; switch: FeatureSwitches }>("admin.pengaturan.ambil");
    setSwitchFitur(result.switch);
  }
  async function loadChildProgress() {
    const target = childUsername.trim();
    if (!target) throw new Error("Masukkan username murid yang terhubung dengan akun ini.");
    if (target.toLocaleLowerCase("id-ID") === user?.username.toLocaleLowerCase("id-ID")) throw new Error("Masukkan username akun murid yang terhubung, bukan username akun wali.");
    const result = await run<{ ok: true; progress: ProgressRow[] }>("progress.get", { username: target });
    setChildProgress(result.progress);
    setLoadedChild(target);
  }

  async function refresh() {
    setBusy(true); setError(""); setMessage("");
    try {
      if (tab === "marked") await loadMarked();
      if (tab === "accounts" && isOwner) await loadAccounts();
      if (tab === "links" && isOwner) await loadLinks();
      if (tab === "audit" && isOwner) await loadAudit();
      if (tab === "langganan" && isOwner) await loadPengaturan();
      if (tab === "progress" && user?.peran === "orang_tua" && childUsername.trim()) await loadChildProgress();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Data belum bisa dimuat.");
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (user) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, tab, filterSubject, filterTopic]);

  async function togglePengaturan(kunci: string, nilai: boolean) {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await run<{ ok: true; switch: FeatureSwitches }>("admin.pengaturan.ubah", { kunci, nilai: !nilai });
      setSwitchFitur(result.switch);
      setMessage("Pengaturan langganan diperbarui.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Pengaturan belum diubah."); }
    finally { setBusy(false); }
  }

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      await run("admin.accounts.create", { username, peran: role, password });
      setMessage(`Akun ${username} berhasil dibuat.`); setUsername(""); setPassword(""); await loadAccounts();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Akun belum dibuat."); }
    finally { setBusy(false); }
  }

  async function createChild(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      await run("anak.buat", { username: anakUsername, password: anakPassword, jenjang: anakJenjang, nama_tampilan: anakNama });
      setMessage(`Akun anak ${anakUsername} berhasil dibuat.`); setAnakUsername(""); setAnakPassword(""); setAnakNama(""); setAnakJenjang("K4");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Akun anak belum dibuat."); }
    finally { setBusy(false); }
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      await run("auth.resetPassword", { username: targetUsername, password: newPassword });
      setMessage("Kata sandi baru berhasil disimpan."); setTargetUsername(""); setNewPassword("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Kata sandi belum diubah."); }
    finally { setBusy(false); }
  }

  async function linkStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      await run("admin.wali.link", { pemegang: holder, murid: student });
      setMessage("Pemetaan wali–murid tersimpan."); setHolder(""); setStudent(""); await loadLinks();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Pemetaan belum tersimpan."); }
    finally { setBusy(false); }
  }

  async function unlinkStudent(item: GuardianLink) {
    setBusy(true); setError(""); setMessage("");
    try { await run("admin.wali.unlink", { pemegang: item.pemegang, murid: item.murid }); setMessage("Pemetaan dihapus."); await loadLinks(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Pemetaan belum dihapus."); }
    finally { setBusy(false); }
  }

  function dismissGroup(questionId: string) {
    setHiddenGroups((current) => new Set(current).add(questionId));
    if (selectedFlag?.questionId === questionId) setSelectedFlag(null);
  }

  const visibleMarks = flagged.filter((group) => !hiddenGroups.has(group.questionId)).filter((group) => {
    if (!filterSubject) return true;
    return topics.find((topic) => topic.id === group.topicId)?.subjectId === filterSubject;
  });
  const questionById = new Map(questionsList.map((question) => [question.id, question]));
  const selectedQuestion = selectedFlag ? questionById.get(selectedFlag.questionId) : undefined;
  const activeTopics = topics.filter((topic) => !filterSubject || topic.subjectId === filterSubject);
  const childUsernames = loadedChild ? [loadedChild] : [];

  return <>
    <div className="admin-intro"><p>Lihat soal yang ditandai murid, kelola akun, dan pantau progres. Semua perubahan penting tetap diproses oleh server.</p><div className="role-info"><ShieldCheck size={17} /> Masuk sebagai <strong>{user?.peran === "pemilik_admin" ? "Pemilik/admin" : user?.peran === "orang_tua" ? "Orang tua" : "Guru"}</strong></div></div>
    <div className="admin-tabs" role="tablist" aria-label="Bagian workbench dewasa">
      {displayedTabs.map((item) => { const Icon = item.icon; return <button role="tab" aria-selected={tab === item.id} className={tab === item.id ? "admin-tab active" : "admin-tab"} onClick={() => { setTab(item.id); setMessage(""); setError(""); }} key={item.id}><Icon size={18} />{item.label}</button>; })}
    </div>
    {error && <div className="notice" role="alert">{error}</div>}
    {message && <div className="success-notice" role="status"><Check size={18} />{message}</div>}
    {busy && <div className="loading-strip"><span className="mini-spinner" /> Memproses…</div>}

    {tab === "progress" && user?.peran === "orang_tua" && <section className="admin-panel guardian-progress-panel">
      <div className="panel-heading"><div><p className="eyebrow">RUANG WALI</p><h2>Progres anak</h2><p>Masukkan username murid yang terhubung. Backend akan memeriksa pemetaan sebelum mengembalikan progres.</p></div></div>
      <form className="guardian-lookup-form" onSubmit={(event) => { event.preventDefault(); void refresh(); }}><label htmlFor="guardian-child-username">Username murid</label><input id="guardian-child-username" value={childUsername} onChange={(event) => { setChildUsername(event.target.value); setLoadedChild(""); setChildProgress([]); }} autoComplete="off" required /><button className="button primary" disabled={busy}><Search size={17} /> Lihat progres</button><button type="button" className="button secondary" disabled={busy || !loadedChild} onClick={() => void refresh()}><ListFilter size={17} /> Muat ulang</button></form>
      {childUsernames.length > 0 ? <div className="guardian-child-list">{childUsernames.map((child) => {
        const childRows = childProgress.filter((row) => row.username === child);
        const attempts = childRows.reduce((sum, row) => sum + row.percobaan, 0);
        const correct = childRows.reduce((sum, row) => sum + row.benar, 0);
        const lastActivity = childRows.map((row) => row.terakhir_pada).filter(Boolean).sort().at(-1);
        return <article className="guardian-child-card" key={child}>
          <div className="guardian-child-head"><span className="guardian-avatar"><CharacterArt character="nusa" variant={{ type: "avatar" }} size={58} alt="Avatar Nusa" /></span><div><p className="eyebrow">MURID TERHUBUNG</p><h3>{child}</h3><p>{lastActivity ? `Aktivitas terakhir tercatat ${formatDate(lastActivity)}` : "Belum ada waktu aktivitas yang tercatat."}</p></div></div>
          <div className="guardian-metrics"><div><strong>{attempts}</strong><span>Percobaan tersimpan</span></div><div><strong>{correct}</strong><span>Jawaban benar</span></div></div>
          <div className="guardian-subject-grid">{subjects.map((subject) => {
            const subjectTopics = topics.filter((topic) => topic.subjectId === subject.id);
            const topicProgress = subjectTopics.map((topic) => ({ topic, row: childRows.find((row) => row.topicId === topic.id) }));
            const subjectAttempts = topicProgress.reduce((sum, item) => sum + (item.row?.percobaan || 0), 0);
            const subjectCorrect = topicProgress.reduce((sum, item) => sum + (item.row?.benar || 0), 0);
            const triedTopics = topicProgress.filter((item) => (item.row?.percobaan || 0) > 0).length;
            const accuracy = subjectAttempts ? Math.round((subjectCorrect / subjectAttempts) * 100) : 0;
            return <section className="guardian-subject-card" key={subject.id} style={{ "--subject-color": subject.color, "--subject-tint": subject.tint } as React.CSSProperties}>
              <div className="guardian-subject-heading"><span className="subject-icon">{subject.icon}</span><div><h4>{subject.name}</h4><p>{subjectCorrect} benar dari {subjectAttempts} percobaan</p></div></div>
              <div className="guardian-subject-summary"><span>{triedTopics} topik dicoba</span><strong>{subjectAttempts ? `${accuracy}% benar` : "Belum ada percobaan"}</strong></div>
              <div className="guardian-topic-list">{topicProgress.map(({ topic, row }) => <div className="guardian-topic-row" key={topic.id}><span>{topic.title}</span><span>{row ? `${row.benar} benar · ${row.percobaan} percobaan` : "Belum dicoba"}</span>{row && row.percobaan > 0 && <span className="guardian-topic-bar"><i style={{ width: `${Math.min(100, (row.benar / row.percobaan) * 100)}%` }} /></span>}</div>)}</div>
            </section>;
          })}</div>
          <p className="guardian-data-note">Angka “percobaan” berasal dari kiriman jawaban tersimpan; jumlah soal unik atau target soal tidak tersedia pada ringkasan backend ini.</p>
        </article>;
      })}</div> : !busy && <div className="empty-state guardian-empty"><BookOpen size={22} />Masukkan username murid di atas. Server akan memeriksa apakah akun tersebut terhubung dengan wali.</div>}
    </section>}

    {tab === "marked" && <section className="admin-panel">
      <div className="panel-heading"><div><p className="eyebrow">BAHAN DISKUSI KELAS</p><h2>Soal yang ditandai murid</h2><p>Urut dari yang paling banyak ditandai. Menyembunyikan grup hanya berlaku di layar ini dan tidak menghapus tanda murid.</p></div></div>
      <div className="filters-row"><label><span>Mapel</span><select value={filterSubject} onChange={(event) => { setFilterSubject(event.target.value); setFilterTopic(""); }}><option value="">Semua mapel</option>{subjects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label className="wide-filter"><span>Topik</span><select value={filterTopic} onChange={(event) => setFilterTopic(event.target.value)}><option value="">Semua topik</option>{activeTopics.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label><button className="button secondary" onClick={() => void refresh()}><ListFilter size={17} /> Muat ulang</button></div>
      <div className="marked-layout"><div className="marked-list">{visibleMarks.map((group) => {
        const question = questionById.get(group.questionId);
        const topic = topics.find((item) => item.id === group.topicId);
        const subject = subjects.find((item) => item.id === topic?.subjectId);
        return <article className={`marked-card ${selectedFlag?.questionId === group.questionId ? "selected" : ""}`} key={group.questionId}><button className="marked-card-select" onClick={() => setSelectedFlag(group)}><span className="marked-count">{group.jumlah}<small>tanda</small></span><span className="marked-card-copy"><small>{subject?.name || topic?.subjectId || "Mapel"} · {topic?.title || group.topicId}</small><strong>{question?.stem || `Soal ${group.questionId}`}</strong><span className="marked-open-hint">Buka detail soal <ArrowUpRight size={14} /></span></span><ArrowUpRight size={18} /></button><details className="flag-names"><summary>Lihat {group.murid.length} nama murid</summary><div className="student-chips">{group.murid.map((name) => <i key={name}>{name}</i>)}</div></details></article>;
      })}{!busy && visibleMarks.length === 0 && <div className="empty-state"><Heart size={22} />Belum ada soal yang ditandai pada filter ini.</div>}</div>
        <aside className="marked-detail">{selectedFlag ? <><div className="detail-header"><span className="eyebrow">DETAIL SOAL</span><button className="icon-button" aria-label="Tutup detail" onClick={() => setSelectedFlag(null)}><X size={18} /></button></div><p className="detail-topic">{subjects.find((subject) => subject.id === topics.find((topic) => topic.id === selectedFlag.topicId)?.subjectId)?.name || "Mapel"} · {topics.find((topic) => topic.id === selectedFlag.topicId)?.title || selectedFlag.topicId}</p><h3>{selectedQuestion?.stem || `Soal ${selectedFlag.questionId}`}</h3>{selectedQuestion && <><div className="detail-choices">{selectedQuestion.choices.map((choice, index) => <p key={index}><b>{String.fromCharCode(65 + index)}.</b> {choice}</p>)}</div><dl className="marked-question-meta"><div><dt>Tingkat kesulitan</dt><dd>{selectedQuestion.difficulty || "Belum dinilai"}</dd></div><div><dt>Status tinjauan</dt><dd>{reviewLabel(selectedQuestion.reviewStatus)}</dd></div><div><dt>Ketersediaan</dt><dd>{selectedQuestion.learnerAvailability === "available" ? "Tersedia" : selectedQuestion.learnerAvailability || "Tidak tercatat"}</dd></div><div><dt>Versi</dt><dd>v{selectedQuestion.version}</dd></div><div><dt>Rujukan CP</dt><dd>{selectedQuestion.cp_ref || "Tidak tercatat"}</dd></div><div><dt>Tujuan ATP</dt><dd>{selectedQuestion.atp_goal_id || "Tidak tercatat"}</dd></div><div><dt>Sumber</dt><dd>{selectedQuestion.sourceIds.join(", ") || "Tidak tercatat"}</dd></div><div><dt>Lokasi sumber</dt><dd>{selectedQuestion.sourceLocator || "Tidak tercatat"}</dd></div></dl></>}{topics.find((topic) => topic.id === selectedFlag.topicId)?.objective && <div className="marked-topic-objective"><strong>Tujuan belajar</strong><p>{topics.find((topic) => topic.id === selectedFlag.topicId)?.objective}</p></div>}<div className="marked-student-detail"><strong>{selectedFlag.jumlah} tanda dari murid</strong><div className="student-chips large">{selectedFlag.murid.map((name) => <i key={name}>{name}</i>)}</div></div><button className="button primary full" onClick={() => dismissGroup(selectedFlag.questionId)}><Check size={17} /> Sudah dibahas · sembunyikan lokal</button><small className="local-only-note">Tindakan ini hanya menyembunyikan grup dari layar ini selama sesi berjalan. Tanda murid tidak dihapus dan tidak ada perubahan yang dikirim ke server.</small></> : <div className="detail-empty"><div className="detail-bubble"><Search size={21} /></div><strong>Pilih satu kartu soal</strong><span>Detailnya akan tampil di sini.</span></div>}</aside></div>
    </section>}

    {tab === "accounts" && <section className="admin-panel"><div className="panel-heading"><div><p className="eyebrow">AKUN PILOT</p><h2>{isOwner ? "Kelola akun" : "Akun anak & reset kata sandi"}</h2><p>{isOwner ? "Akun dibuat oleh pemilik/admin; anak tidak dapat mendaftar sendiri." : "Buat akun untuk anakmu, atau reset kata sandi murid yang terhubung dengan akunmu."}</p></div></div><div className="account-tools">
      {user?.peran === "orang_tua" && <form className="tool-card stack-form" onSubmit={createChild}><h3><Users size={19} /> Buat akun anak</h3><label htmlFor="child-user">Username anak</label><input id="child-user" value={anakUsername} onChange={(event) => setAnakUsername(event.target.value)} required minLength={4} maxLength={24} autoComplete="off" /><label htmlFor="child-pass">Kata sandi anak</label><input id="child-pass" type="password" value={anakPassword} onChange={(event) => setAnakPassword(event.target.value)} required minLength={6} autoComplete="new-password" /><small>Minimal 6 karakter, harus ada angka, huruf, dan simbol, tanpa spasi.</small><label htmlFor="child-jenjang">Jenjang</label><select id="child-jenjang" value={anakJenjang} onChange={(event) => setAnakJenjang(event.target.value)}><option value="K1">Kelas 1</option><option value="K2">Kelas 2</option><option value="K3">Kelas 3</option><option value="K4">Kelas 4</option><option value="K5">Kelas 5</option><option value="K6">Kelas 6</option></select><label htmlFor="child-nama">Nama tampilan</label><input id="child-nama" value={anakNama} onChange={(event) => setAnakNama(event.target.value)} required autoComplete="off" /><button className="button primary" disabled={busy}>Buat akun anak <Plus size={17} /></button></form>}
      <form className="tool-card stack-form" onSubmit={resetPassword}><h3><LockKeyhole size={19} /> Reset kata sandi</h3><label htmlFor="target-user">Username murid</label><input id="target-user" value={targetUsername} onChange={(event) => setTargetUsername(event.target.value)} required autoComplete="off" /><label htmlFor="new-pass">Kata sandi baru</label><input id="new-pass" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required minLength={6} autoComplete="new-password" /><small>Minimal 6 karakter (anak) / 8 karakter (dewasa), harus ada angka, huruf, dan simbol, tanpa spasi. Server memeriksa izin dan aturannya.</small><button className="button secondary" disabled={busy}>Simpan kata sandi</button></form>
      {isOwner && <form className="tool-card stack-form" onSubmit={createAccount}><h3><Users size={19} /> Buat akun</h3><label htmlFor="new-user">Username</label><input id="new-user" value={username} onChange={(event) => setUsername(event.target.value)} required minLength={3} maxLength={32} autoComplete="off" /><label htmlFor="new-role">Peran</label><select id="new-role" value={role} onChange={(event) => setRole(event.target.value as AppRole)}><option value="murid">Murid</option><option value="orang_tua">Orang tua</option><option value="guru">Guru</option><option value="pemilik_admin">Pemilik/admin</option></select><label htmlFor="new-user-pass">Kata sandi awal</label><input id="new-user-pass" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={role === "murid" ? 6 : 8} autoComplete="new-password" /><button className="button primary" disabled={busy}>Buat akun <Plus size={17} /></button></form>}
      {isOwner && <div className="tool-card account-list"><h3><Users size={19} /> Akun yang tersedia</h3><button className="button tiny secondary" onClick={() => void refresh()}>Muat ulang</button>{accounts.map((item) => <div className="account-row" key={item.username}><span><strong>{item.username}</strong><small>{roleLabel(item.peran)}</small></span>{item.terkunci_sampai && <span className="status-pill">Terkunci sementara</span>}</div>)}</div>}
    </div></section>}

    {tab === "links" && isOwner && <section className="admin-panel"><div className="panel-heading"><div><p className="eyebrow">AKSES PROGRES & TANDA</p><h2>Pemetaan wali–murid</h2><p>Setiap murid dipetakan ke satu pemegang akun, sesuai aturan server.</p></div></div><div className="account-tools"><form className="tool-card stack-form" onSubmit={linkStudent}><h3><Link2 size={19} /> Hubungkan akun</h3><label htmlFor="holder">Username orang tua atau guru</label><input id="holder" value={holder} onChange={(event) => setHolder(event.target.value)} required /><label htmlFor="student">Username murid</label><input id="student" value={student} onChange={(event) => setStudent(event.target.value)} required /><button className="button primary" disabled={busy}>Simpan pemetaan <Link2 size={17} /></button></form><div className="tool-card account-list"><h3><Link2 size={19} /> Pemetaan aktif</h3>{links.map((item) => <div className="account-row" key={`${item.pemegang}-${item.murid}`}><span><strong>{item.pemegang} → {item.murid}</strong><small>{roleLabel(item.peran_pemegang)}</small></span><button className="icon-button danger" aria-label={`Lepas ${item.murid}`} onClick={() => void unlinkStudent(item)}><Trash2 size={17} /></button></div>)}{!busy && links.length === 0 && <p className="empty-state">Belum ada pemetaan aktif.</p>}</div></div></section>}

    {tab === "audit" && isOwner && <section className="admin-panel"><div className="panel-heading"><div><p className="eyebrow">RIWAYAT PERUBAHAN</p><h2>Jejak audit</h2><p>Daftar kegiatan yang dicatat backend. Password dan kunci tidak ditampilkan.</p></div><button className="button secondary" onClick={() => void refresh()}>Muat ulang</button></div><div className="audit-list">{audit.map((item, index) => <article className="audit-row" key={`${item.waktu}-${index}`}><span>{formatDate(item.waktu)}</span><strong>{item.aksi}</strong><span>{item.pelaku}</span><p>{item.rincian}</p></article>)}{!busy && audit.length === 0 && <p className="empty-state">Belum ada catatan audit yang dapat ditampilkan.</p>}</div></section>}

    {tab === "langganan" && isOwner && <section className="admin-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">PENGATURAN LANGGANAN</p>
          <h2>Langganan</h2>
          <p>Switch mati = fitur gratis untuk semua dan trial tidak terbakar. Nyalakan hanya bila aplikasi siap disewakan.</p>
        </div>
        <button className="button secondary" disabled={busy} onClick={() => void refresh()}>Muat ulang</button>
      </div>
      <div className="account-tools">
        <div className="tool-card account-list">
          <h3><SlidersHorizontal size={19} /> Switch fitur</h3>
          {switchFitur ? [
            { kunci: "switch_custom", label: "Custom/PH (campur bab/topik)", nilai: switchFitur.custom },
            { kunci: "switch_uts", label: "UTS", nilai: switchFitur.uts },
            { kunci: "switch_uas", label: "UAS", nilai: switchFitur.uas },
            { kunci: "switch_tka", label: "TKA", nilai: switchFitur.tka },
          ].map((fitur) => <div className="account-row" key={fitur.kunci}>
            <span><strong>{fitur.label}</strong><small className="status-pill">{fitur.nilai ? "Nyala" : "Mati"}</small></span>
            <button className="button tiny secondary" disabled={busy} onClick={() => void togglePengaturan(fitur.kunci, fitur.nilai)}>{fitur.nilai ? "Matikan" : "Nyalakan"}</button>
          </div>) : <p className="empty-state">{busy ? "Memuat pengaturan…" : "Pengaturan belum dimuat."}</p>}
        </div>
      </div>
    </section>}
  </>;
}

function reviewLabel(value: string) { return value === "needs_teacher_review" ? "Perlu tinjauan" : value === "approved" ? "Disetujui" : value === "rejected" ? "Ditolak" : value; }
function roleLabel(value: string) { return value === "pemilik_admin" ? "Pemilik/admin" : value === "orang_tua" ? "Orang tua" : value === "guru" ? "Guru" : "Murid"; }
function formatDate(value: string) { if (!value) return ""; const date = new Date(value); return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(date); }
