"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { ArrowUpRight, BookOpen, Check, ChartNoAxesColumn, Heart, Link2, ListFilter, LockKeyhole, Plus, Search, ShieldCheck, SlidersHorizontal, Trash2, Users, X } from "lucide-react";
import AppShell, { AppRole, useSessionUser } from "@/components/app-shell";
import { CharacterArt } from "@/components/character-art";
import { subjects, topics } from "@/content/curriculum";
import { ApiError, gasAction, ProgressRow } from "@/lib/api";
import { readSessionToken } from "@/lib/session";
import { PasswordField, kataSandiValid } from "@/components/password-field";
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
type HargaLangganan = { standar_30: number | null; standar_90: number | null; k6tka_30: number | null; k6tka_90: number | null };
type StatusLangganan = "trial" | "aktif" | "tenggang" | "habis" | "gratis";
type LanggananAnak = { jenjang: string; status: StatusLangganan; premium: boolean; tka: boolean; dalam_tenggang: boolean; trial_tersisa_hari: number | null; habis_pada: string | null };
type AnakLangganan = { username: string; nama_tampilan: string | null; jenjang_akun?: string | null; langganan: LanggananAnak[] };
type InfoWali = { switch: FeatureSwitches; harga: HargaLangganan; tautan_bayar: string | null; anak: AnakLangganan[] };
type PembayaranRow = { id: string; ref_id: string; event: string; email_pembeli: string | null; nama_pembeli: string | null; produk: string | null; jumlah_bayar: number | null; jumlah_terima: number | null; utm_content: string | null; status: string; username_murid: string | null; jenjang: string | null; diproses_oleh: string | null; diproses_pada: string | null; dibuat_pada: string };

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
  const [infoWali, setInfoWali] = useState<InfoWali | null>(null);
  const [hargaForm, setHargaForm] = useState({ standar_30: "", standar_90: "", k6tka_30: "", k6tka_90: "" });
  const [tautanBayar, setTautanBayar] = useState("");
  const [pembayaran, setPembayaran] = useState<PembayaranRow[]>([]);
  const [aktUsername, setAktUsername] = useState("");
  const [aktJenjang, setAktJenjang] = useState("K4");
  const [aktPaket, setAktPaket] = useState<"standar" | "k6_tka">("standar");
  const [aktDurasi, setAktDurasi] = useState<"30" | "90">("30");
  const [aktUpgrade, setAktUpgrade] = useState(false);
  const [konfirmasiAnak, setKonfirmasiAnak] = useState("");
  const [konfirmasiReset, setKonfirmasiReset] = useState("");
  const [konfirmasiAkun, setKonfirmasiAkun] = useState("");
  const [akunJenjang, setAkunJenjang] = useState("K4");
  const [ubahJenjangPilihan, setUbahJenjangPilihan] = useState<Record<string, string>>({});
  const [aksesUsername, setAksesUsername] = useState("");
  const [aksesJenjang, setAksesJenjang] = useState<string[]>([]);
  const [aksesIkutUtama, setAksesIkutUtama] = useState(false);
  const [aksesSemuaFitur, setAksesSemuaFitur] = useState<"tetap" | "buka" | "cabut">("tetap");

  const isOwner = user?.peran === "pemilik_admin";
  const displayedTabs = useMemo(() => {
    const list: { id: WorkTab; label: string; icon: typeof Heart }[] = [
      { id: "marked", label: "Soal yang ditandai", icon: Heart },
    ];
    if (user?.peran === "orang_tua") list.unshift({ id: "progress", label: "Progres anak", icon: ChartNoAxesColumn });
    list.push({ id: "accounts", label: isOwner ? "Akun & password" : "Akun anak", icon: Users });
    if (isOwner) list.push({ id: "links", label: "Wali–murid", icon: Link2 }, { id: "audit", label: "Jejak audit", icon: ShieldCheck }, { id: "langganan", label: "Langganan", icon: SlidersHorizontal });
    else if (user?.peran === "orang_tua") list.push({ id: "langganan", label: "Langganan", icon: SlidersHorizontal });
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
    const result = await run<{ ok: true; switch: FeatureSwitches; harga: HargaLangganan; tautan_bayar: string | null }>("admin.pengaturan.ambil");
    setSwitchFitur(result.switch);
    applyHarga(result.harga, result.tautan_bayar);
  }
  async function loadPembayaran() {
    const result = await run<{ ok: true; pembayaran: PembayaranRow[] }>("admin.pembayaran.list");
    setPembayaran(result.pembayaran);
  }
  async function loadInfoWali() {
    const result = await run<{ ok: true; switch: FeatureSwitches; harga: HargaLangganan; tautan_bayar: string | null; anak: AnakLangganan[] }>("langganan.info");
    setInfoWali({ switch: result.switch, harga: result.harga, tautan_bayar: result.tautan_bayar, anak: result.anak });
  }
  function applyHarga(harga: HargaLangganan, tautan: string | null) {
    setHargaForm({
      standar_30: harga.standar_30 == null ? "" : String(harga.standar_30),
      standar_90: harga.standar_90 == null ? "" : String(harga.standar_90),
      k6tka_30: harga.k6tka_30 == null ? "" : String(harga.k6tka_30),
      k6tka_90: harga.k6tka_90 == null ? "" : String(harga.k6tka_90),
    });
    setTautanBayar(tautan ?? "");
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
      if (tab === "langganan" && isOwner) await Promise.all([loadPengaturan(), loadPembayaran()]);
      if (tab === "langganan" && user?.peran === "orang_tua") await loadInfoWali();
      if (tab === "accounts" && user?.peran === "orang_tua") await loadInfoWali();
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

  async function simpanHarga(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const entries: { kunci: string; nilai: number | string | null }[] = [
        { kunci: "harga_standar_30", nilai: hargaNilai(hargaForm.standar_30) },
        { kunci: "harga_standar_90", nilai: hargaNilai(hargaForm.standar_90) },
        { kunci: "harga_k6tka_30", nilai: hargaNilai(hargaForm.k6tka_30) },
        { kunci: "harga_k6tka_90", nilai: hargaNilai(hargaForm.k6tka_90) },
        { kunci: "tautan_bayar", nilai: tautanBayar.trim() ? tautanBayar.trim() : null },
      ];
      let result: { ok: true; switch: FeatureSwitches; harga: HargaLangganan; tautan_bayar: string | null } | null = null;
      for (const entry of entries) {
        result = await run<{ ok: true; switch: FeatureSwitches; harga: HargaLangganan; tautan_bayar: string | null }>("admin.pengaturan.ubah", { kunci: entry.kunci, nilai: entry.nilai });
      }
      if (result) { setSwitchFitur(result.switch); applyHarga(result.harga, result.tautan_bayar); }
      setMessage("Harga dan tautan bayar tersimpan.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Harga belum tersimpan."); }
    finally { setBusy(false); }
  }

  async function aktivasiLangganan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const result = await run<{ ok: true; username: string; jenjang: string; tka: boolean; mulai_pada: string; habis_pada: string; status: string; email_terkirim: boolean }>("admin.langganan.aktifkan", {
        username: aktUsername.trim(),
        jenjang: aktJenjang,
        paket: aktPaket,
        durasi_hari: Number(aktDurasi),
        upgrade: aktUpgrade,
      });
      setMessage(`Langganan ${result.username} (${result.jenjang}) aktif sampai ${formatDate(result.habis_pada)}. Email pemberitahuan ${result.email_terkirim ? "terkirim" : "tidak terkirim"}.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Langganan belum diaktifkan."); }
    finally { setBusy(false); }
  }

  async function tandaiPembayaran(id: string, status: "diproses" | "diabaikan" | "baru") {
    setBusy(true); setError(""); setMessage("");
    try {
      await run<{ ok: true; id: string; status: string }>("admin.pembayaran.tandai", { id, status });
      setMessage("Status pembayaran diperbarui.");
      await loadPembayaran();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Status pembayaran belum diperbarui."); }
    finally { setBusy(false); }
  }

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      await run("admin.accounts.create", { username, peran: role, password, jenjang: role === "murid" ? akunJenjang : undefined });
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

  async function ubahJenjangAnak(usernameAnak: string) {
    const jenjang = ubahJenjangPilihan[usernameAnak];
    if (!jenjang) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await run("anak.ubahJenjang", { username: usernameAnak, jenjang });
      setMessage(`Jenjang ${usernameAnak} diubah ke Kelas ${jenjang.replace("K", "")}.`);
      await loadInfoWali();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Jenjang belum diubah."); }
    finally { setBusy(false); }
  }

  async function simpanAksesPemilik(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await run<{ ok: true; username: string; peran: string; murid_terdampak: string[] }>("admin.akun.akses", {
        username: aksesUsername.trim(),
        jenjang_terbuka: aksesIkutUtama ? null : aksesJenjang,
        ...(aksesSemuaFitur === "tetap" ? {} : { semua_fitur: aksesSemuaFitur === "buka" }),
      });
      setMessage(`Akses ${result.username} (${result.peran}) diperbarui${result.murid_terdampak.length ? `; fitur berlaku untuk ${result.murid_terdampak.join(", ")}` : ""}.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Akses belum diubah."); }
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
      {user?.peran === "orang_tua" && <form className="tool-card stack-form" onSubmit={createChild}><h3><Users size={19} /> Buat akun anak</h3><label htmlFor="child-user">Username anak</label><input id="child-user" value={anakUsername} onChange={(event) => setAnakUsername(event.target.value)} required minLength={4} maxLength={24} autoComplete="off" /><PasswordField id="child-pass" label="Kata sandi anak" value={anakPassword} onChange={setAnakPassword} minimal={6} konfirmasi={konfirmasiAnak} onKonfirmasiChange={setKonfirmasiAnak} /><label htmlFor="child-jenjang">Jenjang</label><select id="child-jenjang" value={anakJenjang} onChange={(event) => setAnakJenjang(event.target.value)}><option value="K1">Kelas 1</option><option value="K2">Kelas 2</option><option value="K3">Kelas 3</option><option value="K4">Kelas 4</option><option value="K5">Kelas 5</option><option value="K6">Kelas 6</option></select><label htmlFor="child-nama">Nama tampilan</label><input id="child-nama" value={anakNama} onChange={(event) => setAnakNama(event.target.value)} required autoComplete="off" /><button className="button primary" disabled={busy || !kataSandiValid(anakPassword, 6) || konfirmasiAnak !== anakPassword}>Buat akun anak <Plus size={17} /></button></form>}
      {user?.peran === "orang_tua" && <div className="tool-card stack-form"><h3><Users size={19} /> Jenjang anak</h3><small>Anak hanya membuka jenjang yang dipilih di sini. Perubahan tercatat.</small>{(infoWali?.anak || []).map((anak) => <div className="account-row" key={anak.username}><span><strong>{anak.nama_tampilan || anak.username}</strong><small>{anak.username} · {anak.jenjang_akun ? `Kelas ${anak.jenjang_akun.replace("K", "")}` : "semua jenjang"}</small></span><span style={{ display: "flex", gap: 6 }}><select aria-label={`Jenjang ${anak.username}`} value={ubahJenjangPilihan[anak.username] || anak.jenjang_akun || "K4"} onChange={(event) => setUbahJenjangPilihan((prev) => ({ ...prev, [anak.username]: event.target.value }))}><option value="K1">Kelas 1</option><option value="K2">Kelas 2</option><option value="K3">Kelas 3</option><option value="K4">Kelas 4</option><option value="K5">Kelas 5</option><option value="K6">Kelas 6</option></select><button type="button" className="button tiny secondary" disabled={busy} onClick={() => void ubahJenjangAnak(anak.username)}>Simpan</button></span></div>)}{!busy && (infoWali?.anak || []).length === 0 && <p className="empty-state">Belum ada akun anak.</p>}</div>}
      <form className="tool-card stack-form" onSubmit={resetPassword}><h3><LockKeyhole size={19} /> Reset kata sandi</h3><label htmlFor="target-user">Username murid</label><input id="target-user" value={targetUsername} onChange={(event) => setTargetUsername(event.target.value)} required autoComplete="off" /><PasswordField id="new-pass" label="Kata sandi baru" value={newPassword} onChange={setNewPassword} minimal={6} konfirmasi={konfirmasiReset} onKonfirmasiChange={setKonfirmasiReset} /><small>Untuk akun dewasa minimal 8 karakter. Server memeriksa izin dan aturannya.</small><button className="button secondary" disabled={busy || !kataSandiValid(newPassword, 6) || konfirmasiReset !== newPassword}>Simpan kata sandi</button></form>
      {isOwner && <form className="tool-card stack-form" onSubmit={createAccount}><h3><Users size={19} /> Buat akun</h3><label htmlFor="new-user">Username</label><input id="new-user" value={username} onChange={(event) => setUsername(event.target.value)} required minLength={3} maxLength={32} autoComplete="off" /><label htmlFor="new-role">Peran</label><select id="new-role" value={role} onChange={(event) => setRole(event.target.value as AppRole)}><option value="murid">Murid</option><option value="orang_tua">Orang tua</option><option value="guru">Guru</option><option value="pemilik_admin">Pemilik/admin</option></select>{role === "murid" && <><label htmlFor="new-user-jenjang">Jenjang</label><select id="new-user-jenjang" value={akunJenjang} onChange={(event) => setAkunJenjang(event.target.value)}><option value="K1">Kelas 1</option><option value="K2">Kelas 2</option><option value="K3">Kelas 3</option><option value="K4">Kelas 4</option><option value="K5">Kelas 5</option><option value="K6">Kelas 6</option></select></>}<PasswordField id="new-user-pass" label="Kata sandi awal" value={password} onChange={setPassword} minimal={role === "murid" ? 6 : 8} konfirmasi={konfirmasiAkun} onKonfirmasiChange={setKonfirmasiAkun} /><button className="button primary" disabled={busy || !kataSandiValid(password, role === "murid" ? 6 : 8) || konfirmasiAkun !== password}>Buat akun <Plus size={17} /></button></form>}
      {isOwner && <div className="tool-card stack-form"><h3><ShieldCheck size={19} /> Dashboard pemilik</h3><small>Untuk mengelola semua akun dari laptop, buka dashboard lebar khusus pemilik.</small><a className="button primary" href="/naranusa/pemilik/">Buka dashboard pemilik</a></div>}
      {isOwner && <form className="tool-card stack-form" onSubmit={simpanAksesPemilik}><h3><ShieldCheck size={19} /> Kontrol akses pemilik</h3><small>Buka satu jenjang, beberapa jenjang, semua jenjang, dan/atau semua fitur untuk anak, orang tua, atau guru. Untuk orang tua/guru, semua fitur berlaku ke murid yang terhubung.</small><label htmlFor="akses-user">Username</label><input id="akses-user" value={aksesUsername} onChange={(event) => setAksesUsername(event.target.value)} required autoComplete="off" placeholder="Username anak / orang tua / guru" /><label>Jenjang yang dibuka</label><div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{["K1", "K2", "K3", "K4", "K5", "K6"].map((j) => <label key={j} style={{ display: "inline-flex", gap: 4, alignItems: "center", fontWeight: 400 }}><input type="checkbox" style={{ width: "auto", minHeight: "auto" }} disabled={aksesIkutUtama} checked={aksesJenjang.includes(j)} onChange={(event) => setAksesJenjang((prev) => event.target.checked ? [...prev, j] : prev.filter((x) => x !== j))} /> Kelas {j.replace("K", "")}</label>)}</div><label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontWeight: 400 }}><input type="checkbox" style={{ width: "auto", minHeight: "auto", marginTop: 4 }} checked={aksesIkutUtama} onChange={(event) => setAksesIkutUtama(event.target.checked)} /> <span>Ikuti jenjang utama anak (hapus daftar khusus)</span></label><label htmlFor="akses-fitur">Semua fitur berbayar</label><select id="akses-fitur" value={aksesSemuaFitur} onChange={(event) => setAksesSemuaFitur(event.target.value as "tetap" | "buka" | "cabut")}><option value="tetap">Tidak diubah</option><option value="buka">Buka semua fitur (semua jenjang + TKA)</option><option value="cabut">Cabut akses manual</option></select><button className="button primary" disabled={busy || (!aksesIkutUtama && aksesJenjang.length === 0)}>Simpan akses <ShieldCheck size={17} /></button></form>}
      {isOwner && <div className="tool-card account-list"><h3><Users size={19} /> Akun yang tersedia</h3><button className="button tiny secondary" onClick={() => void refresh()}>Muat ulang</button>{accounts.map((item) => <div className="account-row" key={item.username}><span><strong>{item.username}</strong><small>{roleLabel(item.peran)}</small></span>{item.terkunci_sampai && <span className="status-pill">Terkunci sementara</span>}</div>)}</div>}
    </div></section>}

    {tab === "links" && isOwner && <section className="admin-panel"><div className="panel-heading"><div><p className="eyebrow">AKSES PROGRES & TANDA</p><h2>Pemetaan wali–murid</h2><p>Setiap murid dipetakan ke satu pemegang akun, sesuai aturan server.</p></div></div><div className="account-tools"><form className="tool-card stack-form" onSubmit={linkStudent}><h3><Link2 size={19} /> Hubungkan akun</h3><label htmlFor="holder">Username orang tua atau guru</label><input id="holder" value={holder} onChange={(event) => setHolder(event.target.value)} required /><label htmlFor="student">Username murid</label><input id="student" value={student} onChange={(event) => setStudent(event.target.value)} required /><button className="button primary" disabled={busy}>Simpan pemetaan <Link2 size={17} /></button></form><div className="tool-card account-list"><h3><Link2 size={19} /> Pemetaan aktif</h3>{links.map((item) => <div className="account-row" key={`${item.pemegang}-${item.murid}`}><span><strong>{item.pemegang} → {item.murid}</strong><small>{roleLabel(item.peran_pemegang)}</small></span><button className="icon-button danger" aria-label={`Lepas ${item.murid}`} onClick={() => void unlinkStudent(item)}><Trash2 size={17} /></button></div>)}{!busy && links.length === 0 && <p className="empty-state">Belum ada pemetaan aktif.</p>}</div></div></section>}

    {tab === "audit" && isOwner && <section className="admin-panel"><div className="panel-heading"><div><p className="eyebrow">RIWAYAT PERUBAHAN</p><h2>Jejak audit</h2><p>Daftar kegiatan yang dicatat backend. Password dan kunci tidak ditampilkan.</p></div><button className="button secondary" onClick={() => void refresh()}>Muat ulang</button></div><div className="audit-list">{audit.map((item, index) => <article className="audit-row" key={`${item.waktu}-${index}`}><span>{formatDate(item.waktu)}</span><strong>{item.aksi}</strong><span>{item.pelaku}</span><p>{item.rincian}</p></article>)}{!busy && audit.length === 0 && <p className="empty-state">Belum ada catatan audit yang dapat ditampilkan.</p>}</div></section>}

    {tab === "langganan" && user?.peran === "orang_tua" && <section className="admin-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">LANGGANAN ANAK</p>
          <h2>Langganan</h2>
          <p>Lihat status langganan anak dan tautan pembayaran yang tersedia.</p>
        </div>
        <button className="button secondary" disabled={busy} onClick={() => void refresh()}>Muat ulang</button>
      </div>
      {!infoWali ? <div className="empty-state">{busy ? "Memuat informasi langganan…" : "Informasi langganan belum dimuat. Tekan Muat ulang untuk melihat status anak."}</div> : (() => {
        const info = infoWali;
        const switchAktif = info.switch.custom || info.switch.uts || info.switch.uas || info.switch.tka;
        if (!switchAktif) {
          return <>
            <div className="success-notice" role="status"><Check size={18} /> Saat ini semua fitur NaraNusa gratis.</div>
            <div className="tool-card"><p>Fitur berbayar belum diberlakukan. Anak dapat memakai semua fitur tanpa langganan.</p></div>
          </>;
        }
        const hargaItems = [
          { label: "Standar 30 hari", nilai: info.harga.standar_30 },
          { label: "Standar 90 hari", nilai: info.harga.standar_90 },
          { label: "Kelas 6 + TKA 30 hari", nilai: info.harga.k6tka_30 },
          { label: "Kelas 6 + TKA 90 hari", nilai: info.harga.k6tka_90 },
        ];
        const hargaTerisi = hargaItems.filter((item) => item.nilai != null);
        return <div className="account-tools">
          <div className="tool-card account-list">
            <h3><SlidersHorizontal size={19} /> Daftar harga</h3>
            {hargaTerisi.length > 0 ? hargaTerisi.map((item) => <div className="account-row" key={item.label}><span><strong>{item.label}</strong></span><span>{formatRupiah(item.nilai)}</span></div>) : <p>Harga belum diumumkan. Hubungi admin untuk berlangganan.</p>}
          </div>
          {info.anak.length > 0 ? info.anak.map((anak) => {
            const namaAnak = anak.nama_tampilan || anak.username;
            const barisJenjang = anak.langganan.filter((row) => row.jenjang === "K4" || row.jenjang === "K6");
            return <article className="tool-card account-list" key={anak.username}>
              <h3><Users size={19} /> {namaAnak}</h3>
              {barisJenjang.length > 0 ? barisJenjang.map((row) => <div className="account-row" key={`${anak.username}-${row.jenjang}`}>
                <span>
                  <strong>{jenjangLabel(row.jenjang)}</strong>
                  <small>{statusLanggananLabel(row)}</small>
                </span>
                {row.tka && <span className="status-pill">+ TKA</span>}
                {info.tautan_bayar ? <a className="button tiny primary" href={tautanBayarAnak(info.tautan_bayar, anak.username, row.jenjang)} target="_blank" rel="noreferrer">Bayar {jenjangLabel(row.jenjang)} untuk {namaAnak}</a> : <small>Hubungi admin untuk tautan pembayaran.</small>}
              </div>) : <p className="empty-state">Belum ada data langganan untuk Kelas 4 atau Kelas 6.</p>}
            </article>;
          }) : <div className="empty-state"><Users size={22} />Belum ada anak yang terhubung dengan akun ini.</div>}
          <div className="tool-card">
            <h3><ShieldCheck size={19} /> Setelah pembayaran</h3>
            <p>Setelah bayar, langganan diaktifkan admin paling lama 24 jam. Pemberitahuan dikirim lewat email. Progres anak tetap tersimpan.</p>
          </div>
        </div>;
      })()}
    </section>}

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

        <form className="tool-card stack-form" onSubmit={simpanHarga}>
          <h3><SlidersHorizontal size={19} /> Harga & tautan bayar</h3>
          <label htmlFor="harga-standar-30">Standar 30 hari</label>
          <input id="harga-standar-30" type="number" min="0" placeholder="Belum diisi" value={hargaForm.standar_30} onChange={(event) => setHargaForm({ ...hargaForm, standar_30: event.target.value })} />
          <label htmlFor="harga-standar-90">Standar 90 hari</label>
          <input id="harga-standar-90" type="number" min="0" placeholder="Belum diisi" value={hargaForm.standar_90} onChange={(event) => setHargaForm({ ...hargaForm, standar_90: event.target.value })} />
          <label htmlFor="harga-k6tka-30">Kelas 6 + TKA 30 hari</label>
          <input id="harga-k6tka-30" type="number" min="0" placeholder="Belum diisi" value={hargaForm.k6tka_30} onChange={(event) => setHargaForm({ ...hargaForm, k6tka_30: event.target.value })} />
          <label htmlFor="harga-k6tka-90">Kelas 6 + TKA 90 hari</label>
          <input id="harga-k6tka-90" type="number" min="0" placeholder="Belum diisi" value={hargaForm.k6tka_90} onChange={(event) => setHargaForm({ ...hargaForm, k6tka_90: event.target.value })} />
          <label htmlFor="tautan-bayar">Tautan pembayaran</label>
          <input id="tautan-bayar" value={tautanBayar} onChange={(event) => setTautanBayar(event.target.value)} placeholder="Belum diisi" autoComplete="off" />
          <small>Kosongkan bila belum ditentukan. Harga tampil ke wali hanya bila switch nyala.</small>
          <button className="button primary" disabled={busy}>Simpan harga <Check size={17} /></button>
        </form>

        <form className="tool-card stack-form" onSubmit={aktivasiLangganan}>
          <h3><Users size={19} /> Aktivasi langganan</h3>
          <label htmlFor="akt-username">Username murid</label>
          <input id="akt-username" value={aktUsername} onChange={(event) => setAktUsername(event.target.value)} required autoComplete="off" />
          <label htmlFor="akt-jenjang">Jenjang</label>
          <select id="akt-jenjang" value={aktJenjang} onChange={(event) => setAktJenjang(event.target.value)}>
            <option value="K1">Kelas 1</option>
            <option value="K2">Kelas 2</option>
            <option value="K3">Kelas 3</option>
            <option value="K4">Kelas 4</option>
            <option value="K5">Kelas 5</option>
            <option value="K6">Kelas 6</option>
          </select>
          <label htmlFor="akt-paket">Paket</label>
          <select id="akt-paket" value={aktPaket} onChange={(event) => setAktPaket(event.target.value as "standar" | "k6_tka")}>
            <option value="standar">Standar</option>
            <option value="k6_tka">Kelas 6 + TKA</option>
          </select>
          <label htmlFor="akt-durasi">Durasi</label>
          <select id="akt-durasi" value={aktDurasi} onChange={(event) => setAktDurasi(event.target.value as "30" | "90")}>
            <option value="30">30 hari</option>
            <option value="90">90 hari</option>
          </select>
          <label htmlFor="akt-upgrade"><input id="akt-upgrade" type="checkbox" checked={aktUpgrade} onChange={(event) => setAktUpgrade(event.target.checked)} /> Upgrade ke TKA (langganan Kelas 6 standar yang masih aktif)</label>
          <button className="button primary" disabled={busy}>Aktifkan</button>
        </form>

        <div className="tool-card account-list">
          <h3><ListFilter size={19} /> Pembayaran masuk</h3>
          {pembayaran.map((item) => <div className="account-row" key={item.id}>
            <span>
              <strong>{item.produk || "Produk tidak tercatat"}</strong>
              <small>{item.nama_pembeli || "Nama tidak tercatat"} · {item.email_pembeli || "Email tidak tercatat"}</small>
              <small>{formatRupiah(item.jumlah_bayar)} · {formatDate(item.dibuat_pada)}</small>
              {item.utm_content && <small>Kode rujukan: {item.utm_content}</small>}
            </span>
            <span className="status-pill">{pembayaranStatusLabel(item.status)}</span>
            <span>
              {item.status === "baru" ? <><button className="button tiny primary" disabled={busy} onClick={() => void tandaiPembayaran(item.id, "diproses")}>Diproses</button><button className="button tiny secondary" disabled={busy} onClick={() => void tandaiPembayaran(item.id, "diabaikan")}>Diabaikan</button></> : <button className="button tiny secondary" disabled={busy} onClick={() => void tandaiPembayaran(item.id, "baru")}>Kembalikan ke baru</button>}
            </span>
          </div>)}
          {!busy && pembayaran.length === 0 && <p className="empty-state">Belum ada pembayaran masuk.</p>}
        </div>
      </div>
    </section>}
  </>;
}

function reviewLabel(value: string) { return value === "needs_teacher_review" ? "Perlu tinjauan" : value === "approved" ? "Disetujui" : value === "rejected" ? "Ditolak" : value; }
function roleLabel(value: string) { return value === "pemilik_admin" ? "Pemilik/admin" : value === "orang_tua" ? "Orang tua" : value === "guru" ? "Guru" : "Murid"; }
function formatDate(value: string) { if (!value) return ""; const date = new Date(value); return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(date); }
function formatRupiah(nilai: number | null | undefined) {
  if (nilai === null || nilai === undefined) return "belum diisi";
  return "Rp" + new Intl.NumberFormat("id-ID").format(nilai);
}
function pembayaranStatusLabel(value: string) { return value === "diproses" ? "Diproses" : value === "diabaikan" ? "Diabaikan" : "Baru"; }
function jenjangLabel(value: string) { return value === "K4" ? "Kelas 4" : value === "K6" ? "Kelas 6" : value; }
function statusLanggananLabel(row: LanggananAnak) {
  if (row.status === "aktif") return row.habis_pada ? `Aktif sampai ${formatDate(row.habis_pada)}` : "Aktif";
  if (row.status === "trial") return row.trial_tersisa_hari == null ? "Masa coba" : `Masa coba, sisa ${row.trial_tersisa_hari} hari`;
  if (row.status === "tenggang") return row.habis_pada ? `Masa tenggang sampai ${formatDate(row.habis_pada)}` : "Masa tenggang";
  if (row.status === "habis") return "Habis";
  return "Belum berlangganan";
}
function tautanBayarAnak(tautan: string, username: string, jenjang: string) {
  const separator = tautan.includes("?") ? "&" : "?";
  return `${tautan}${separator}utm_source=naranusa&utm_content=${username}:${jenjang}`;
}
function hargaNilai(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const angka = Number(trimmed);
  if (!Number.isFinite(angka)) throw new Error("Harga harus berupa angka.");
  return angka;
}
