"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { createContext, type MouseEvent as ReactMouseEvent, ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { BookOpen, GraduationCap, Home, LogOut, ShieldCheck, Trophy, UserRound } from "lucide-react";
import { ApiError, gasAction, readGasStagingFromUrl } from "@/lib/api";
import { CharacterImage, StudentCharacterName } from "@/components/character-art";
import { readJenjang } from "@/lib/jenjang";
import { clearSessionToken, readSessionToken } from "@/lib/session";

export type AppRole = "murid" | "orang_tua" | "guru" | "pemilik_admin";
export type SessionUser = { username: string; peran: AppRole; nama_tampilan?: string; karakter?: StudentCharacterName; jenjang?: string | null; jenjang_terbuka?: string[] | null };
type NavLinkItem = { href: string; label: string; icon: typeof BookOpen; onClick?: (event: ReactMouseEvent) => void };
const SessionContext = createContext<SessionUser | null>(null);
const SessionUpdateContext = createContext<((patch: Partial<SessionUser>) => void) | null>(null);
export function useSessionUser() { return useContext(SessionContext); }
export function useUpdateSessionUser() { return useContext(SessionUpdateContext); }

export default function AppShell({ children, audience, title }: { children: ReactNode; audience: "student" | "adult"; title: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState("");
  const [jenjang, setJenjang] = useState(4);
  const updateSessionUser = (patch: Partial<SessionUser>) => setUser((current) => current ? { ...current, ...patch } : current);

  useEffect(() => {
    // Tangkap ?gas=staging di sini (bukan hanya di dashboard): AppShell
    // render sebelum anak-anaknya, dan saat belum login anak (dashboard)
    // tidak pernah mount — jadi flag staging akan hilang kalau hanya dibaca
    // di dashboard. Dibaca di sini, flag tersimpan sebelum redirect /masuk.
    readGasStagingFromUrl();
    let active = true;
    const token = readSessionToken();
    if (!token) {
      router.replace("/masuk");
      return () => { active = false; };
    }
    gasAction<{ ok: true; username: string; peran: AppRole; nama_tampilan?: string; karakter?: StudentCharacterName; jenjang?: string | null; jenjang_terbuka?: string[] | null }>("me.get", { token })
      .then((result) => { if (active) setUser({ username: result.username, peran: result.peran, nama_tampilan: result.nama_tampilan || undefined, karakter: result.karakter || "nara", jenjang: result.jenjang || null, jenjang_terbuka: result.jenjang_terbuka || null }); })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.code === "UNAUTHORIZED") {
          clearSessionToken();
          router.replace("/masuk");
        } else {
          setProblem(error instanceof Error ? error.message : "Belum bisa memeriksa sesi. Coba lagi.");
        }
      })
      .finally(() => { if (active) setLoading(false); });
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/naranusa/sw.js", { scope: "/naranusa/" }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    if (!user) return;
    if (audience === "student" && user.peran !== "murid") router.replace("/admin");
    if (audience === "adult" && user.peran === "murid") router.replace("/");
  }, [audience, router, user]);

  useEffect(() => {
    setJenjang(readJenjang(user?.username));
  }, [user?.username, pathname]);

  const allowed = !!user && ((audience === "student" && user.peran === "murid") || (audience === "adult" && user.peran !== "murid"));
  const roleLabel = useMemo(() => user?.peran === "pemilik_admin" ? "Pemilik/admin" : user?.peran === "orang_tua" ? "Orang tua" : user?.peran === "guru" ? "Guru" : "Murid", [user]);

  async function logout() {
    const token = readSessionToken();
    try { if (token) await gasAction<{ ok: true }>("auth.logout", { token }); } catch { /* Local logout must still finish. */ }
    clearSessionToken();
    router.replace("/masuk");
  }

  if (loading || !allowed) {
    return <main className="center-page"><section className="message-card loading-card"><Image src="/naranusa/icon-512.png" alt="" aria-hidden="true" width={72} height={72} className="loading-bird" /><div className="mini-spinner" /><p>{problem || "Memeriksa sesi belajar…"}</p>{problem && <button className="button secondary" onClick={() => window.location.reload()}>Coba lagi</button>}</section></main>;
  }

  const latihanHref = jenjang === 6 ? "/" : "/mapel/matematika";
  const openLatihan = () => {
    const current = readJenjang(user?.username);
    router.push(current === 6 ? "/" : "/mapel/matematika");
  };

  const links: NavLinkItem[] = audience === "student"
    ? [{ href: "/", label: "Beranda", icon: GraduationCap }, { href: latihanHref, label: "Topik", icon: BookOpen, onClick: (event) => { event.preventDefault(); openLatihan(); } }, { href: "/hadiah", label: "Hadiah", icon: Trophy }, { href: "/profil", label: "Profil", icon: UserRound }]
    : [{ href: "/admin", label: "Workbench dewasa", icon: ShieldCheck }];

  const isLatihanPath = pathname.startsWith("/mapel/") || pathname.startsWith("/latihan");
  const isNavActive = (item: NavLinkItem) =>
    item.label === "Topik" || item.label === "Latihan" ? isLatihanPath : pathname === item.href;
  const approvedScreen = audience === "student" && ["/", "/profil", "/latihan"].includes(pathname.replace(/\/$/, "") || "/");
  const mobileLinks: NavLinkItem[] = approvedScreen
    ? [{ href: "/", label: "Beranda", icon: Home }, { href: latihanHref, label: "Latihan", icon: BookOpen, onClick: (event) => { event.preventDefault(); openLatihan(); } }, { href: "/profil", label: "Profil", icon: UserRound }]
    : links;

  return (
    <SessionContext.Provider value={user}>
      <SessionUpdateContext.Provider value={updateSessionUser}>
      <div className="app-frame">
        <header className="app-header">
          <Link href={audience === "adult" ? "/admin" : "/"} className="brand-link"><span className="brand-mark"><Image src="/naranusa/icon.svg" alt="" aria-hidden="true" width={44} height={44} /></span><span className="brand-text"><strong>NaraNusa</strong><small>{audience === "adult" ? "Workbench dewasa" : "jelajah ilmu, seru!"}</small></span></Link>
          <nav className="header-nav" aria-label={audience === "adult" ? "Menu dewasa" : "Menu belajar"}>
            {links.map((item) => { const Icon = item.icon; return <Link className={isNavActive(item) ? "nav-link active" : "nav-link"} href={item.href} key={item.label} onClick={item.onClick}><Icon size={18} /><span>{item.label}</span></Link>; })}
          </nav>
          <div className="account-bar">{audience === "student" && <CharacterImage character={user.karakter || "nara"} variant="face" size={40} className="header-avatar" alt="" />}<span className="role-chip">{roleLabel}</span><span className="account-name">{user.username}</span><button className="icon-button" onClick={logout} aria-label="Keluar" title="Keluar"><LogOut size={18} /></button></div>
        </header>
        <main className="page-main"><div className="page-heading"><div><p className="eyebrow">{audience === "adult" ? "AREA DEWASA" : `RUANG BELAJAR KELAS ${jenjang}`}</p><h1>{title}</h1></div>{audience === "adult" && <span className="secure-label"><ShieldCheck size={16} /> Akses terkelola</span>}</div>{children}</main>
        <nav className="mobile-dock" aria-label="Navigasi bawah">
          {mobileLinks.map((item) => { const Icon = item.icon; const active = isNavActive(item); return <Link className={active ? "active" : ""} href={item.href} key={item.label} onClick={item.onClick}><Icon size={19} /><span>{item.label}</span></Link>; })}
        </nav>
      </div>
      </SessionUpdateContext.Provider>
    </SessionContext.Provider>
  );
}
