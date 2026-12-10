import type { Metadata, Viewport } from "next";
import "@fontsource-variable/nunito";
import "./globals.css";

const basePath = "/naranusa";

export const metadata: Metadata = {
  title: "NaraNusa — Belajar Seru SD",
  description: "Latihan semua jenjang SD (Kelas 1–6), Kurikulum Merdeka — soal kurasi dengan pembahasan, progres tersimpan aman di server.",
  applicationName: "NaraNusa",
  manifest: `${basePath}/manifest.webmanifest`,
  appleWebApp: { capable: true, title: "NaraNusa", statusBarStyle: "default" },
  icons: { icon: `${basePath}/icon.svg`, apple: `${basePath}/icon-512.png` },
};

export const viewport: Viewport = {
  themeColor: "#f7f8fc",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
