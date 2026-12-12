"use client";

import { useEffect, useState } from "react";
import LatihanScreen from "@/components/latihan-screen";
import LatihanK4Screen from "@/components/latihan-k4-screen";
import QuizScreen from "@/components/quiz-screen";

// Rute /latihan dipakai tiga layar:
// - ?mapel=mtk|bi|ipas|pp|inggris|pai|pjok → Latihan Biasa Kelas 6.
// - ?jenjang=4&mapel={id mapel K4} → Latihan v2 Kelas 4 (multi-bab + UTS/UAS).
// - ?topicId=... (atau tanpa param) → latihan Kelas 4 seperti sebelumnya.
// Pemilihan dibaca dari window.location.search setelah mount, pola yang
// sama seperti QuizScreen membaca topicId.
const MAPEL_K4 = new Set([
  "matematika",
  "bahasa-indonesia",
  "ipas",
  "pendidikan-pancasila",
  "teknologi-informasi-komunikasi",
  "pendidikan-agama-islam",
  "pjok",
  "seni",
  "bahasa-inggris",
]);

type MapelK6 = "mtk" | "bi" | "ipas" | "pp" | "inggris" | "pai" | "pjok";
const MAPEL_K6 = new Set(["mtk", "bi", "ipas", "pp", "inggris", "pai", "pjok"]);

export default function PracticePage() {
  const [layar, setLayar] = useState<"memuat" | "kelas6" | "kelas4v2" | "kelas4">("memuat");
  const [mapel, setMapel] = useState<MapelK6>("mtk");
  const [mapelK4, setMapelK4] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const m = params.get("mapel");
    const jenjang = params.get("jenjang");
    if (jenjang === "4" && m !== null && MAPEL_K4.has(m)) {
      setMapelK4(m);
      setLayar("kelas4v2");
      return;
    }
    if (m !== null && MAPEL_K6.has(m)) { setMapel(m as MapelK6); setLayar("kelas6"); }
    else setLayar("kelas4");
  }, []);

  if (layar === "kelas6") return <LatihanScreen mapel={mapel} />;
  if (layar === "kelas4v2") return <LatihanK4Screen subjectId={mapelK4} />;
  if (layar === "kelas4") return <QuizScreen />;
  return <p>Memuat…</p>;
}
