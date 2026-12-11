"use client";
import Image from "next/image";

import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail, UserRound } from "lucide-react";
import "@fontsource-variable/nunito";
import { CharacterArt } from "@/components/character-art";
import { SceneBanner } from "@/components/scene-banner";
import "@/components/mockup.css";
import { gasAction } from "@/lib/api";

type CekResponse = { ok: true; tersedia: boolean };
type DaftarResponse = { ok: true; username: string; email: string; verifikasiTerkirim: boolean; verifikasiBelumDikonfigurasi: boolean };
type KirimUlangResponse = { ok: true; username: string; email: string; verifikasiTerkirim: boolean; verifikasiBelumDikonfigurasi: boolean; sudahTerverifikasi: boolean };

function pesanError(error: unknown): string {
  return error instanceof Error ? error.message : "Tidak bisa memproses sekarang. Coba lagi.";
}

export default function DaftarPage() {
  const [nama, setNama] = useState("");
  const [email, setEmail] = useState("");
  const [noHp, setNoHp] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [persetujuan, setPersetujuan] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [terdaftar, setTerdaftar] = useState<{ username: string; email: string; verifikasiTerkirim: boolean } | null>(null);

  const [petunjukUsername, setPetunjukUsername] = useState("");
  const [petunjukEmail, setPetunjukEmail] = useState("");
  const timerUsername = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timerEmail = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timerUsername.current) clearTimeout(timerUsername.current);
    const nilai = username.trim();
    if (!nilai) { setPetunjukUsername(""); return; }
    timerUsername.current = setTimeout(() => {
      gasAction<CekResponse>("pendaftaran.cekUsername", { username: nilai })
        .then((hasil) => setPetunjukUsername(hasil.tersedia ? "Username tersedia." : "Username sudah dipakai. Coba username lain."))
        .catch((error: unknown) => setPetunjukUsername(pesanError(error)));
    }, 500);
    return () => { if (timerUsername.current) clearTimeout(timerUsername.current); };
  }, [username]);

  useEffect(() => {
    if (timerEmail.current) clearTimeout(timerEmail.current);
    const nilai = email.trim();
    if (!nilai) { setPetunjukEmail(""); return; }
    timerEmail.current = setTimeout(() => {
      gasAction<CekResponse>("pendaftaran.cekEmail", { email: nilai })
        .then((hasil) => setPetunjukEmail(hasil.tersedia ? "Email bisa dipakai." : "Email sudah terdaftar. Masuk atau minta tautan reset password."))
        .catch((error: unknown) => setPetunjukEmail(pesanError(error)));
    }, 500);
    return () => { if (timerEmail.current) clearTimeout(timerEmail.current); };
  }, [email]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setBusy(true);
    try {
      const hasil = await gasAction<DaftarResponse>("pendaftaran.daftar", {
        nama, email, no_hp: noHp, username, password, persetujuan,
      });
      setTerdaftar({ username: hasil.username, email: hasil.email, verifikasiTerkirim: hasil.verifikasiTerkirim });
    } catch (error) {
      setMessage(pesanError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-art" aria-label="NaraNusa">
        <Link href="/" className="brand-link">
          <span className="brand-mark" aria-hidden="true"><Image src="/naranusa/icon.svg" alt="" aria-hidden="true" width={44} height={44} /></span>
          <span><strong>Nara<span>Nusa</span></strong><small>jelajah ilmu, seru!</small></span>
        </Link>
        <SceneBanner>
          <CharacterArt character="nara" alt="Nara melambai" />
          <CharacterArt character="nusa" alt="Nusa menyapa" />
        </SceneBanner>
        <div className="login-art-copy"><h1>Daftar sebagai wali</h1><p>Buat akun wali, lalu buatkan akun untuk anakmu.</p></div>
      </section>
      <section className="login-form-side" aria-labelledby="daftar-heading">
        <div className="login-card">
          {terdaftar ? (
            <LayarVerifikasi
              username={terdaftar.username}
              email={terdaftar.email}
              verifikasiTerkirim={terdaftar.verifikasiTerkirim}
            />
          ) : (
            <>
              <h2 id="daftar-heading">Daftar sebagai wali</h2>
              <p className="muted">Yang mendaftar adalah orang tua/wali. Anak tidak bisa mendaftar sendiri.</p>
              <form onSubmit={submit} className="stack-form">
                <label htmlFor="nama">Nama wali</label>
                <input id="nama" name="nama" autoComplete="name" required value={nama} onChange={(event) => setNama(event.target.value)} placeholder="Nama Anda" />
                <label htmlFor="email">Email</label>
                <div className="input-with-icon"><Mail size={19} aria-hidden="true" /><input id="email" name="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="email@contoh.id" /></div>
                {petunjukEmail && <p className="privacy-note" role="status">{petunjukEmail}</p>}
                <label htmlFor="no-hp">Nomor HP (opsional)</label>
                <input id="no-hp" name="no_hp" autoComplete="tel" value={noHp} onChange={(event) => setNoHp(event.target.value)} placeholder="08xxxxxxxxxx" />
                <label htmlFor="username">Username</label>
                <div className="input-with-icon"><UserRound size={19} aria-hidden="true" /><input id="username" name="username" autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Username akun wali" /></div>
                {petunjukUsername && <p className="privacy-note" role="status">{petunjukUsername}</p>}
                <label htmlFor="password">Kata sandi</label>
                <div className="input-with-icon password-input"><LockKeyhole size={19} aria-hidden="true" /><input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Minimal 8 karakter" /><button type="button" className="password-toggle" aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}</button></div>
                <p className="privacy-note">Kata sandi minimal 8 karakter, harus ada angka, huruf, dan simbol, tanpa spasi. Tidak ada batas maksimal. Contoh: Kucing-2026!</p>
                <label style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 8, fontWeight: 400 }}><input type="checkbox" style={{ width: "auto", minHeight: "auto", marginTop: 4 }} checked={persetujuan} onChange={(event) => setPersetujuan(event.target.checked)} /> <span>Saya sudah membaca dan menyetujui <Link href="/privasi/">Kebijakan Privasi</Link> dan <Link href="/syarat/">Syarat dan Ketentuan</Link> NaraNusa, termasuk persetujuan pemrosesan data anak saya.</span></label>
                {message && <p className="notice" role="alert">{message}</p>}
                <button type="submit" className="button primary full" disabled={busy}>{busy ? "Sedang mendaftar…" : <>Daftar <ArrowRight size={19} aria-hidden="true" /></>}</button>
              </form>
              <p className="privacy-note">Sudah punya akun? <Link href="/masuk/">Masuk di sini</Link>.</p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

function LayarVerifikasi({ username, email, verifikasiTerkirim }: { username: string; email: string; verifikasiTerkirim: boolean }) {
  const [pesan, setPesan] = useState("");
  const [sibuk, setSibuk] = useState(false);
  const [hitungMundur, setHitungMundur] = useState(0);
  const [mode, setMode] = useState<"info" | "ganti" | "bantuan">("info");
  const [password, setPassword] = useState("");
  const [emailBaru, setEmailBaru] = useState("");
  const [pesanBantuan, setPesanBantuan] = useState("");
  const [emailAktif, setEmailAktif] = useState(email);

  useEffect(() => {
    if (hitungMundur <= 0) return;
    const timer = setTimeout(() => setHitungMundur((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [hitungMundur]);

  async function kirimUlang() {
    setPesan(""); setSibuk(true);
    try {
      const hasil = await gasAction<KirimUlangResponse>("pendaftaran.kirimUlang", { username });
      if (hasil.sudahTerverifikasi) {
        setPesan("Email sudah terverifikasi, silakan masuk.");
      } else if (hasil.verifikasiTerkirim) {
        setPesan("Tautan verifikasi baru sudah dikirim. Cek inbox dan folder spam/promosi.");
      } else {
        setPesan("Layanan email masih disiapkan, jadi tautan belum bisa dikirim. Coba lagi nanti, atau pakai tombol minta bantuan di bawah.");
      }
      setHitungMundur(60);
    } catch (error) {
      setPesan(pesanError(error));
    } finally { setSibuk(false); }
  }

  async function gantiEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPesan(""); setSibuk(true);
    try {
      const hasil = await gasAction<DaftarResponse>("pendaftaran.gantiEmail", { username, password, emailBaru });
      setEmailAktif(hasil.email);
      setPesan(hasil.verifikasiTerkirim
        ? "Email diganti. Tautan verifikasi baru sudah dikirim ke email baru. Cek inbox dan folder spam/promosi."
        : "Email diganti. Tautan verifikasi akan dikirim ke email baru setelah layanan email aktif.");
      setMode("info"); setPassword(""); setEmailBaru("");
    } catch (error) {
      setPesan(pesanError(error));
    } finally { setSibuk(false); }
  }

  async function mintaBantuan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPesan(""); setSibuk(true);
    try {
      await gasAction<{ ok: true }>("pendaftaran.mintaBantuan", { username, email: emailAktif, pesan: pesanBantuan });
      setPesan("Permintaan dicatat. Andri akan memverifikasi manual.");
      setMode("info"); setPesanBantuan("");
    } catch (error) {
      setPesan(pesanError(error));
    } finally { setSibuk(false); }
  }

  return (
    <>
      <h2>Verifikasi email Anda</h2>
      <p className="muted">Akun <strong>{username}</strong> sudah dibuat. Verifikasi email <strong>{emailAktif}</strong> untuk mengaktifkan akun.</p>
      {verifikasiTerkirim ? (
        <p className="notice" role="status">Email verifikasi sudah dikirim ke {emailAktif}. Cek kotak masuk dan folder spam/promosi.</p>
      ) : (
        <p className="notice" role="status">Layanan email masih disiapkan, jadi tautan verifikasi belum bisa dikirim saat ini. Akun Anda tetap tercatat; begitu layanan email aktif, Anda bisa meminta tautan baru dari halaman ini.</p>
      )}
      <p className="muted">{verifikasiTerkirim ? "Tautan berlaku 1 jam dan hanya bisa dipakai sekali." : "Kalau tautan sudah dikirim nanti, cek juga folder spam/promosi. Tautan berlaku 1 jam dan hanya bisa dipakai sekali."}</p>
      {pesan && <p className="notice" role={pesan.startsWith("Email sudah") ? "status" : "alert"}>{pesan}</p>}
      <div className="stack-form">
        <button type="button" className="button primary full" disabled={sibuk || hitungMundur > 0} onClick={() => void kirimUlang()}>
          {hitungMundur > 0 ? `Minta tautan baru (${hitungMundur} detik)` : "Minta tautan baru"}
        </button>
        <button type="button" className="button secondary full" onClick={() => setMode(mode === "ganti" ? "info" : "ganti")}>Ganti email</button>
        <button type="button" className="button secondary full" onClick={() => setMode(mode === "bantuan" ? "info" : "bantuan")}>Minta bantuan (verifikasi manual)</button>
      </div>
      {mode === "ganti" && (
        <form onSubmit={gantiEmail} className="stack-form">
          <label htmlFor="ganti-password">Kata sandi akun wali</label>
          <input id="ganti-password" type="password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Kata sandi Anda" />
          <label htmlFor="email-baru">Email baru</label>
          <input id="email-baru" type="email" required value={emailBaru} onChange={(event) => setEmailBaru(event.target.value)} placeholder="email-baru@contoh.id" />
          <button type="submit" className="button primary full" disabled={sibuk}>Simpan email baru</button>
        </form>
      )}
      {mode === "bantuan" && (
        <form onSubmit={mintaBantuan} className="stack-form">
          <label htmlFor="pesan-bantuan">Pesan (opsional)</label>
          <input id="pesan-bantuan" value={pesanBantuan} onChange={(event) => setPesanBantuan(event.target.value)} placeholder="Mis. email verifikasi tidak sampai" />
          <button type="submit" className="button primary full" disabled={sibuk}>Kirim permintaan bantuan</button>
        </form>
      )}
      <p className="privacy-note">Sudah terverifikasi? <Link href="/masuk/">Masuk di sini</Link>.</p>
    </>
  );
}
