"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { gasAction, ApiError } from "@/lib/api";
import { readSessionToken, clearSessionToken } from "@/lib/session";
import { PasswordField, kataSandiValid } from "@/components/password-field";
import "./pemilik.css";

type Akun = {
  username: string; peran: string; nama_tampilan: string | null;
  email: string | null; email_terverifikasi: boolean;
  jenjang: string | null; jenjang_terbuka: string[] | null;
  dibuat_oleh: string | null; dibuat_pada: string;
  terkunci_sampai: string; jumlah_murid: number;
  langganan: string | null; premium_manual: boolean;
};
type Statistik = Record<string, number>;
type Pembayaran = {
  id: number; ref_id: string; email_pembeli: string | null;
  nama_pembeli: string | null; produk: string | null;
  jumlah_bayar: number | null; status: string; dibuat_pada: string;
};
type Audit = { waktu: string; pelaku: string; aksi: string; rincian: string };
type SwitchFitur = { custom: boolean; uts: boolean; uas: boolean; tka: boolean };

const JENJANG = ["K1", "K2", "K3", "K4", "K5", "K6"];
const LABEL_PERAN: Record<string, string> = {
  murid: "Murid", orang_tua: "Orang tua", guru: "Guru", pemilik_admin: "Pemilik",
};

function tanggal(iso: string): string {
  if (!iso) return "-";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}
function rupiah(n: number | null): string {
  return n === null ? "-" : `Rp${n.toLocaleString("id-ID")}`;
}

export default function PemilikPage() {
  const router = useRouter();
  const [siap, setSiap] = useState(false);
  const [statistik, setStatistik] = useState<Statistik>({});
  const [akun, setAkun] = useState<Akun[]>([]);
  const [pembayaran, setPembayaran] = useState<Pembayaran[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [switchFitur, setSwitchFitur] = useState<SwitchFitur | null>(null);
  const [pesan, setPesan] = useState("");
  const [galat, setGalat] = useState("");
  const [sibuk, setSibuk] = useState(false);
  const [cari, setCari] = useState("");
  const [saringPeran, setSaringPeran] = useState("");
  const [saringJenjang, setSaringJenjang] = useState("");
  const [terpilih, setTerpilih] = useState<Akun | null>(null);
  const [aksesJenjang, setAksesJenjang] = useState<string[]>([]);
  const [aksesIkutUtama, setAksesIkutUtama] = useState(false);
  const [aksesFitur, setAksesFitur] = useState<"tetap" | "buka" | "cabut">("tetap");
  const [kataSandiBaru, setKataSandiBaru] = useState("");
  const [konfirmasi, setKonfirmasi] = useState("");
  const [aktJenjang, setAktJenjang] = useState("K4");
  const [aktPaket, setAktPaket] = useState<"standar" | "k6_tka">("standar");
  const [aktDurasi, setAktDurasi] = useState<"30" | "90">("30");

  const run = useCallback(async <T extends { ok: true }>(action: string, data: Record<string, unknown> = {}): Promise<T> => {
    const token = readSessionToken();
    if (!token) throw new ApiError("UNAUTHORIZED", "Sesi berakhir.");
    return gasAction<T>(action, { token, ...data });
  }, []);

  const muat = useCallback(async () => {
    const [dash, bayar, aud, peng] = await Promise.all([
      run<{ ok: true; statistik: Statistik; accounts: Akun[] }>("admin.dashboard"),
      run<{ ok: true; pembayaran: Pembayaran[] }>("admin.pembayaran.list").catch(() => ({ ok: true as const, pembayaran: [] })),
      run<{ ok: true; audit: Audit[] }>("admin.audit.list", { limit: 50 }).catch(() => ({ ok: true as const, audit: [] })),
      run<{ ok: true; switch: SwitchFitur }>("admin.pengaturan.ambil").catch(() => null),
    ]);
    setStatistik(dash.statistik);
    setAkun(dash.accounts);
    setPembayaran(bayar.pembayaran);
    setAudit(aud.audit);
    if (peng) setSwitchFitur(peng.switch);
  }, [run]);

  useEffect(() => {
    const token = readSessionToken();
    if (!token) { router.replace("/masuk/"); return; }
    gasAction<{ ok: true; peran: string }>("me.get", { token })
      .then(async (me) => {
        if (me.peran !== "pemilik_admin") { router.replace("/"); return; }
        await muat();
        setSiap(true);
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.code === "UNAUTHORIZED") {
          clearSessionToken();
          router.replace("/masuk/");
        } else {
          setGalat(e instanceof Error ? e.message : "Dashboard belum bisa dimuat.");
          setSiap(true);
        }
      });
  }, [router, muat]);

  const akunTampil = useMemo(() => akun.filter((a) => {
    if (saringPeran && a.peran !== saringPeran) return false;
    if (saringJenjang && a.jenjang !== saringJenjang && !(a.jenjang_terbuka || []).includes(saringJenjang)) return false;
    if (cari) {
      const q = cari.toLowerCase();
      return [a.username, a.nama_tampilan || "", a.email || ""].some((v) => v.toLowerCase().includes(q));
    }
    return true;
  }), [akun, cari, saringPeran, saringJenjang]);

  function pilih(a: Akun) {
    setTerpilih(a);
    setAksesJenjang(a.jenjang_terbuka || (a.jenjang ? [a.jenjang] : []));
    setAksesIkutUtama(false);
    setAksesFitur("tetap");
    setKataSandiBaru(""); setKonfirmasi("");
    setPesan(""); setGalat("");
  }

  async function jalankan(fn: () => Promise<string>) {
    setSibuk(true); setPesan(""); setGalat("");
    try {
      setPesan(await fn());
      await muat();
    } catch (e) {
      setGalat(e instanceof Error ? e.message : "Belum berhasil. Coba lagi.");
    } finally { setSibuk(false); }
  }

  const kartu: Array<[string, number]> = [
    ["Total akun", statistik.total_akun || 0],
    ["Murid", statistik.murid || 0],
    ["Orang tua", statistik.wali || 0],
    ["Wali terverifikasi", statistik.wali_terverifikasi || 0],
    ["Guru", statistik.guru || 0],
    ["Pendaftar 7 hari", statistik.pendaftar_7_hari || 0],
    ["Pendaftar 30 hari", statistik.pendaftar_30_hari || 0],
    ["Murid aktif 7 hari", statistik.murid_aktif_7_hari || 0],
    ["Soal dikerjakan", statistik.soal_dikerjakan || 0],
    ["Langganan aktif", statistik.langganan_aktif || 0],
    ["Trial aktif", statistik.trial_aktif || 0],
    ["Pembayaran baru", statistik.pembayaran_baru || 0],
  ];

  if (!siap) return <main className="pemilik"><p>Memuat dashboard pemilik…</p></main>;

  return (
    <main className="pemilik">
      <header className="pemilik-kepala">
        <div>
          <h1>Dashboard Pemilik NaraNusa</h1>
          <p>Kelola semua akun, akses jenjang, fitur, langganan, dan pembayaran.</p>
        </div>
        <button type="button" className="pemilik-tombol" disabled={sibuk} onClick={() => void jalankan(async () => { await muat(); return "Data dimuat ulang."; })}>Muat ulang</button>
      </header>

      {pesan && <p className="pemilik-pesan" role="status">{pesan}</p>}
      {galat && <p className="pemilik-galat" role="alert">{galat}</p>}

      <section className="pemilik-kartu-grid" aria-label="Statistik">
        {kartu.map(([label, nilai]) => (
          <div className="pemilik-kartu" key={label}><strong>{nilai.toLocaleString("id-ID")}</strong><span>{label}</span></div>
        ))}
      </section>

      {switchFitur && (
        <section className="pemilik-panel">
          <h2>Switch fitur berbayar</h2>
          <div className="pemilik-switch-grid">
            {(Object.keys(switchFitur) as Array<keyof SwitchFitur>).map((kunci) => (
              <button key={kunci} type="button" disabled={sibuk}
                className={`pemilik-switch${switchFitur[kunci] ? " nyala" : ""}`}
                onClick={() => void jalankan(async () => {
                  const r = await run<{ ok: true; switch: SwitchFitur }>("admin.pengaturan.ubah", { kunci: `switch_${kunci}`, nilai: !switchFitur[kunci] });
                  setSwitchFitur(r.switch);
                  return `Switch ${kunci.toUpperCase()} ${r.switch[kunci] ? "dinyalakan" : "dimatikan"}.`;
                })}>
                {kunci === "custom" ? "Custom/PH" : kunci.toUpperCase()}: {switchFitur[kunci] ? "Nyala" : "Mati"}
              </button>
            ))}
          </div>
          <small>Switch mati = fitur gratis untuk semua dan trial tidak terbakar.</small>
        </section>
      )}

      <section className="pemilik-panel">
        <h2>Semua akun ({akunTampil.length} dari {akun.length})</h2>
        <div className="pemilik-saring">
          <input type="search" placeholder="Cari username, nama, atau email…" value={cari} onChange={(e) => setCari(e.target.value)} />
          <select value={saringPeran} onChange={(e) => setSaringPeran(e.target.value)} aria-label="Saring peran">
            <option value="">Semua peran</option>
            {Object.entries(LABEL_PERAN).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select value={saringJenjang} onChange={(e) => setSaringJenjang(e.target.value)} aria-label="Saring jenjang">
            <option value="">Semua jenjang</option>
            {JENJANG.map((j) => <option key={j} value={j}>Kelas {j.replace("K", "")}</option>)}
          </select>
        </div>
        <div className="pemilik-tabel-bungkus">
          <table className="pemilik-tabel">
            <thead><tr>
              <th>Username</th><th>Nama</th><th>Peran</th><th>Email</th>
              <th>Jenjang</th><th>Terbuka</th><th>Langganan</th><th>Premium manual</th>
              <th>Murid terhubung</th><th>Dibuat</th><th></th>
            </tr></thead>
            <tbody>
              {akunTampil.map((a) => (
                <tr key={a.username} className={terpilih?.username === a.username ? "terpilih" : ""}>
                  <td><strong>{a.username}</strong></td>
                  <td>{a.nama_tampilan || "-"}</td>
                  <td>{LABEL_PERAN[a.peran] || a.peran}</td>
                  <td>{a.email ? `${a.email}${a.email_terverifikasi ? " ✓" : " (belum verifikasi)"}` : "-"}</td>
                  <td>{a.jenjang ? `Kelas ${a.jenjang.replace("K", "")}` : "bebas"}</td>
                  <td>{a.jenjang_terbuka ? a.jenjang_terbuka.map((j) => j.replace("K", "")).join(", ") : "-"}</td>
                  <td>{a.langganan || "-"}</td>
                  <td>{a.premium_manual ? "Ya" : "-"}</td>
                  <td>{a.jumlah_murid || "-"}</td>
                  <td>{tanggal(a.dibuat_pada)}</td>
                  <td><button type="button" className="pemilik-tombol kecil" onClick={() => pilih(a)}>Kelola</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {akunTampil.length === 0 && <p>Tidak ada akun yang cocok.</p>}
        </div>
      </section>

      {terpilih && (
        <section className="pemilik-panel">
          <h2>Kelola {terpilih.username} ({LABEL_PERAN[terpilih.peran] || terpilih.peran})</h2>
          <div className="pemilik-kelola-grid">
            <form className="pemilik-form" onSubmit={(e) => { e.preventDefault(); void jalankan(async () => {
              const r = await run<{ ok: true; murid_terdampak: string[] }>("admin.akun.akses", {
                username: terpilih.username,
                jenjang_terbuka: aksesIkutUtama ? null : aksesJenjang,
                ...(aksesFitur === "tetap" ? {} : { semua_fitur: aksesFitur === "buka" }),
              });
              return `Akses ${terpilih.username} diperbarui${r.murid_terdampak.length ? `; fitur berlaku untuk ${r.murid_terdampak.join(", ")}` : ""}.`;
            }); }}>
              <h3>Akses jenjang + semua fitur</h3>
              <div className="pemilik-centang">
                {JENJANG.map((j) => (
                  <label key={j}>
                    <input type="checkbox" disabled={aksesIkutUtama} checked={aksesJenjang.includes(j)}
                      onChange={(e) => setAksesJenjang((prev) => e.target.checked ? [...prev, j] : prev.filter((x) => x !== j))} />
                    Kelas {j.replace("K", "")}
                  </label>
                ))}
              </div>
              <label className="pemilik-centang-satu">
                <input type="checkbox" checked={aksesIkutUtama} onChange={(e) => setAksesIkutUtama(e.target.checked)} />
                Ikuti jenjang utama anak (hapus daftar khusus)
              </label>
              <label>Semua fitur berbayar
                <select value={aksesFitur} onChange={(e) => setAksesFitur(e.target.value as typeof aksesFitur)}>
                  <option value="tetap">Tidak diubah</option>
                  <option value="buka">Buka semua fitur (semua jenjang + TKA)</option>
                  <option value="cabut">Cabut akses manual</option>
                </select>
              </label>
              <button type="submit" className="pemilik-tombol utama" disabled={sibuk || (!aksesIkutUtama && aksesJenjang.length === 0)}>Simpan akses</button>
            </form>

            <form className="pemilik-form" onSubmit={(e) => { e.preventDefault(); void jalankan(async () => {
              await run("auth.resetPassword", { username: terpilih.username, password: kataSandiBaru });
              setKataSandiBaru(""); setKonfirmasi("");
              return `Kata sandi ${terpilih.username} sudah direset.`;
            }); }}>
              <h3>Reset kata sandi</h3>
              <PasswordField id="pemilik-reset" label="Kata sandi baru" value={kataSandiBaru}
                onChange={setKataSandiBaru} minimal={terpilih.peran === "murid" ? 6 : 8}
                konfirmasi={konfirmasi} onKonfirmasiChange={setKonfirmasi} />
              <button type="submit" className="pemilik-tombol utama"
                disabled={sibuk || !kataSandiValid(kataSandiBaru, terpilih.peran === "murid" ? 6 : 8) || konfirmasi !== kataSandiBaru}>
                Simpan kata sandi
              </button>
            </form>

            {terpilih.peran === "murid" && (
              <form className="pemilik-form" onSubmit={(e) => { e.preventDefault(); void jalankan(async () => {
                const r = await run<{ ok: true; habis_pada: string; email_terkirim: boolean }>("admin.langganan.aktifkan", {
                  username: terpilih.username, jenjang: aktJenjang, paket: aktPaket, durasi_hari: Number(aktDurasi),
                });
                return `Langganan ${terpilih.username} aktif sampai ${tanggal(r.habis_pada)}. Email ${r.email_terkirim ? "terkirim" : "tidak terkirim"}.`;
              }); }}>
                <h3>Aktivasi langganan manual</h3>
                <label>Jenjang
                  <select value={aktJenjang} onChange={(e) => setAktJenjang(e.target.value)}>
                    {JENJANG.map((j) => <option key={j} value={j}>Kelas {j.replace("K", "")}</option>)}
                  </select>
                </label>
                <label>Paket
                  <select value={aktPaket} onChange={(e) => setAktPaket(e.target.value as typeof aktPaket)}>
                    <option value="standar">Standar</option>
                    <option value="k6_tka">K6 + TKA</option>
                  </select>
                </label>
                <label>Durasi
                  <select value={aktDurasi} onChange={(e) => setAktDurasi(e.target.value as typeof aktDurasi)}>
                    <option value="30">30 hari</option>
                    <option value="90">90 hari</option>
                  </select>
                </label>
                <button type="submit" className="pemilik-tombol utama" disabled={sibuk}>Aktifkan</button>
              </form>
            )}
          </div>
        </section>
      )}

      <section className="pemilik-panel">
        <h2>Pembayaran Lynk.id ({pembayaran.length})</h2>
        <div className="pemilik-tabel-bungkus">
          <table className="pemilik-tabel">
            <thead><tr><th>Waktu</th><th>Pembeli</th><th>Produk</th><th>Jumlah</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {pembayaran.map((p) => (
                <tr key={p.id}>
                  <td>{tanggal(p.dibuat_pada)}</td>
                  <td>{p.nama_pembeli || "-"}<br /><small>{p.email_pembeli || ""}</small></td>
                  <td>{p.produk || "-"}</td>
                  <td>{rupiah(p.jumlah_bayar)}</td>
                  <td>{p.status}</td>
                  <td>
                    {p.status === "baru" && <>
                      <button type="button" className="pemilik-tombol kecil" disabled={sibuk}
                        onClick={() => void jalankan(async () => { await run("admin.pembayaran.tandai", { id: p.id, status: "diproses" }); return "Pembayaran ditandai diproses."; })}>Diproses</button>{" "}
                      <button type="button" className="pemilik-tombol kecil" disabled={sibuk}
                        onClick={() => void jalankan(async () => { await run("admin.pembayaran.tandai", { id: p.id, status: "diabaikan" }); return "Pembayaran diabaikan."; })}>Diabaikan</button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pembayaran.length === 0 && <p>Belum ada pembayaran masuk.</p>}
        </div>
      </section>

      <section className="pemilik-panel">
        <h2>Jejak audit terakhir</h2>
        <div className="pemilik-tabel-bungkus">
          <table className="pemilik-tabel">
            <thead><tr><th>Waktu</th><th>Pelaku</th><th>Aksi</th><th>Rincian</th></tr></thead>
            <tbody>
              {audit.map((a, i) => (
                <tr key={`${a.waktu}-${i}`}><td>{tanggal(a.waktu)}</td><td>{a.pelaku}</td><td>{a.aksi}</td><td>{a.rincian}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
