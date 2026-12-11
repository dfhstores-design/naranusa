"use client";
import Image from "next/image";

import Link from "next/link";
import { useEffect, useState } from "react";
import "@fontsource-variable/nunito";
import { CharacterArt } from "@/components/character-art";
import { SceneBanner } from "@/components/scene-banner";
import "@/components/mockup.css";
import { gasAction } from "@/lib/api";

type VerifikasiResponse = { ok: true; username: string };

export default function VerifikasiPage() {
  const [status, setStatus] = useState<"memproses" | "sukses" | "gagal">("memproses");
  const [username, setUsername] = useState("");
  const [pesan, setPesan] = useState("");

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token") || "";
    if (!token) {
      setStatus("gagal");
      setPesan("Tautan verifikasi tidak valid atau sudah kedaluwarsa. Minta tautan baru.");
      return;
    }
    gasAction<VerifikasiResponse>("pendaftaran.verifikasi", { token })
      .then((hasil) => {
        setUsername(hasil.username);
        setStatus("sukses");
      })
      .catch((error: unknown) => {
        setStatus("gagal");
        setPesan(error instanceof Error ? error.message : "Tautan verifikasi tidak valid atau sudah kedaluwarsa. Minta tautan baru.");
      });
  }, []);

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
        <div className="login-art-copy"><h1>Verifikasi email</h1><p>Memeriksa tautan verifikasi Anda.</p></div>
      </section>
      <section className="login-form-side" aria-labelledby="verifikasi-heading">
        <div className="login-card">
          <h2 id="verifikasi-heading">Verifikasi email</h2>
          {status === "memproses" && <p className="muted" role="status">Sedang memeriksa tautan…</p>}
          {status === "sukses" && (
            <>
              <p className="success-notice" role="status">Email akun <strong>{username}</strong> sudah terverifikasi. Akun Anda aktif — silakan masuk.</p>
              <Link className="button primary full" href="/masuk/">Masuk</Link>
            </>
          )}
          {status === "gagal" && (
            <>
              <p className="notice" role="alert">{pesan}</p>
              <p className="muted">Tautan berlaku 1 jam dan hanya bisa dipakai sekali. Minta tautan baru dari halaman pendaftaran, atau minta bantuan verifikasi manual.</p>
              <Link className="button primary full" href="/daftar/">Ke halaman pendaftaran</Link>
              <p className="privacy-note">Sudah punya akun? <Link href="/masuk/">Masuk di sini</Link>.</p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
