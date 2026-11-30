"use client";

import { useEffect, useState } from "react";
import LatihanScreen from "@/components/latihan-screen";
import QuizScreen from "@/components/quiz-screen";

// Rute /latihan dipakai dua layar:
// - ?mapel=mtk → Latihan Biasa Kelas 6 (per sub-bab, 20 soal).
// - ?topicId=... (atau tanpa param) → latihan Kelas 4 seperti sebelumnya.
// Pemilihan dibaca dari window.location.search setelah mount, pola yang
// sama seperti QuizScreen membaca topicId.
export default function PracticePage() {
  const [layar, setLayar] = useState<"memuat" | "kelas6" | "kelas4">("memuat");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setLayar(params.get("mapel") === "mtk" ? "kelas6" : "kelas4");
  }, []);

  if (layar === "kelas6") return <LatihanScreen />;
  if (layar === "kelas4") return <QuizScreen />;
  return <p>Memuat…</p>;
}
