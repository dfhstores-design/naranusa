"use client";
import Image from "next/image";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole } from "lucide-react";
import "@fontsource-variable/nunito";
import { CharacterArt } from "@/components/character-art";
import { SceneBanner } from "@/components/scene-banner";
import "@/components/mockup.css";
import { gasAction } from "@/lib/api";

export default function LupaPasswordPage() {
  const [token, setToken] = useState("");
  const [emailAtauUsername, setEmailAtauUsername] = useState("");
  const [passwordBaru, setPasswordBaru] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pesan, setPesan] = useState("");
  const [sukses, setSukses] = useState(false);
  const [sibuk, setSibuk] = useState(false);

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("token") || "");
  }, []);

  async function mintaTautan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPesan(""); setSibuk(true);
    try {
      const nilai = emailAtauUsername.trim();
      const badan = nilai.includes("@") ? { email: nilai } : { username: nilai };
      await gasAction<{ ok: true; resetTerkirim: boolean }>("auth.mintaReset", badan);
      setPesan("Kalau email terdaftar, tautan reset sudah dikirim. Cek inbox dan folder spam/promosi. Tautan berlaku 1 jam dan hanya bisa dipakai sekali.");
    } catch (error) {
      setPesan(error instanceof Error ? error.message : "Tidak bisa memproses sekarang. Coba lagi.");
    } finally { setSibuk(false); }
  }

  async function simpanPasswordBaru(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPesan(""); setSibuk(true);
    try {
      await gasAction<{ ok: true; username: string }>("auth.resetDenganToken", { token, password: passwordBaru });
      setSukses(true);
    } catch (error) {
      setPesan(error instanceof Error ? error.message : "Tidak bisa memproses sekarang. Coba lagi.");
    } finally { setSibuk(false); }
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
        <div className="login-art-copy"><h1>Lupa kata sandi</h1><p>Minta tautan reset lewat email Anda.</p></div>
      </section>
      <section className="login-form-side" aria-labelledby="lupa-heading">
        <div className="login-card">
          <h2 id="lupa-heading">Lupa kata sandi</h2>
          {sukses ? (
            <>
              <p className="success-notice" role="status">Kata sandi baru sudah tersimpan. Silakan masuk dengan kata sandi baru Anda.</p>
              <Link className="button primary full" href="/masuk/">Masuk</Link>
            </>
          ) : token ? (
            <>
              <p className="muted">Masukkan kata sandi baru untuk akun Anda. Kata sandi minimal 8 karakter (wali) atau 6 karakter (anak), harus ada angka, huruf, dan simbol, tanpa spasi.</p>
              <form onSubmit={simpanPasswordBaru} className="stack-form">
                <label htmlFor="password-baru">Kata sandi baru</label>
                <div className="input-with-icon password-input"><LockKeyhole size={19} aria-hidden="true" /><input id="password-baru" name="password" type={showPassword ? "text" : "password"} autoComplete="new-password" required value={passwordBaru} onChange={(event) => setPasswordBaru(event.target.value)} placeholder="Kata sandi baru" /><button type="button" className="password-toggle" aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}</button></div>
                {pesan && <p className="notice" role="alert">{pesan}</p>}
                <button type="submit" className="button primary full" disabled={sibuk}>{sibuk ? "Sedang menyimpan…" : <>Simpan kata sandi baru <ArrowRight size={19} aria-hidden="true" /></>}</button>
              </form>
            </>
          ) : (
            <>
              <p className="muted">Masukkan email atau username akun wali Anda. Kami kirimkan tautan reset ke email terdaftar.</p>
              <form onSubmit={mintaTautan} className="stack-form">
                <label htmlFor="email-username">Email atau username</label>
                <input id="email-username" name="email-username" autoComplete="username" required value={emailAtauUsername} onChange={(event) => setEmailAtauUsername(event.target.value)} placeholder="email@contoh.id atau username" />
                {pesan && <p className="notice" role="status">{pesan}</p>}
                <button type="submit" className="button primary full" disabled={sibuk}>{sibuk ? "Sedang mengirim…" : <>Minta tautan reset <ArrowRight size={19} aria-hidden="true" /></>}</button>
              </form>
              <p className="privacy-note">Ingat kata sandinya? <Link href="/masuk/">Masuk di sini</Link>. Belum punya akun? <Link href="/daftar/">Daftar sebagai wali</Link>.</p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
