export interface Subject {
  id: string;
  name: string;
  shortName: string;
  icon: string;
  color: string;
  tint: string;
  description: string;
}

export const SUBJECTS: Subject[] = [
  {
    id: "matematika",
    name: "Matematika",
    shortName: "MTK",
    icon: "✦",
    color: "#6b56d9",
    tint: "#f1efff",
    description: "Angka, pola, bentuk, dan data",
  },
  {
    id: "bahasa-indonesia",
    name: "Bahasa Indonesia",
    shortName: "B. Indo",
    icon: "❝",
    color: "#ec765f",
    tint: "#fff1ec",
    description: "Membaca, berbicara, dan menulis",
  },
  {
    id: "ipas",
    name: "IPAS",
    shortName: "IPAS",
    icon: "✿",
    color: "#249d87",
    tint: "#e9f8f3",
    description: "Sains dan kehidupan sekitar",
  },
  {
    id: "pendidikan-pancasila",
    name: "Pendidikan Pancasila",
    shortName: "P. Pancasila",
    icon: "♡",
    color: "#e4a62b",
    tint: "#fff7e5",
    description: "Nilai, aturan, dan hidup bersama",
  },
  {
    id: "teknologi-informasi-komunikasi",
    name: "Informatika",
    shortName: "TIK",
    icon: "⌨",
    color: "#2e7cd6",
    tint: "#e8f1fc",
    description: "Komputer, internet, dan data",
  },
  {
    id: "pendidikan-agama-islam",
    name: "Pendidikan Agama Islam",
    shortName: "PAI",
    icon: "☪",
    color: "#2f9e44",
    tint: "#e6f5e9",
    description: "Iman, akhlak, dan ibadah",
  },
  {
    id: "pjok",
    name: "PJOK",
    shortName: "PJOK",
    icon: "◎",
    color: "#c2335d",
    tint: "#ffe8eb",
    description: "Gerak, olahraga, dan hidup sehat",
  },
  {
    id: "seni",
    name: "Seni",
    shortName: "Seni",
    icon: "♪",
    color: "#d55aad",
    tint: "#fee7f4",
    description: "Seni rupa, musik, tari, dan teater",
  },
  {
    id: "bahasa-inggris",
    name: "Bahasa Inggris",
    shortName: "Inggris",
    icon: "Aa",
    color: "#9b6bce",
    tint: "#f3eaff",
    description: "Bahasa Inggris untuk sehari-hari",
  },
];
