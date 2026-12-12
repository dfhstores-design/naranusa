-- 0011_latihan_mode_5_mapel_k6.sql — Pemetaan UTS/UAS 5 mapel baru Kelas 6
-- (IPAS, PP, Inggris, PAI, PJOK; soal primer lolos 12 Des 2026).
-- Semester ganjil = separuh bab pertama, genap = sisanya;
-- UTS = separuh pertama semester, UAS = seluruh bab semester.
BEGIN;
DELETE FROM naranusa.latihan_mode_kelas6 WHERE mapel IN ('ipas','pp','inggris','pai','pjok');
INSERT INTO naranusa.latihan_mode_kelas6 (mapel, sumber_id, mode, bab_daftar) VALUES
  ('ipas', 'ipas-rev2025', 'uts-ganjil', '["Makanan Bergizi untuk Kesehatan Pencernaanmu", "Tarik dan Embuskan"]'::jsonb),
  ('ipas', 'ipas-rev2025', 'uas-ganjil', '["Makanan Bergizi untuk Kesehatan Pencernaanmu", "Tarik dan Embuskan", "Jejak Sang Pahlawan"]'::jsonb),
  ('ipas', 'ipas-rev2025', 'uts-genap', '["Kearifan Lokal, Warisan Leluhur untuk Persatuan Bangsa", "Energi untuk Masa Depan"]'::jsonb),
  ('ipas', 'ipas-rev2025', 'uas-genap', '["Kearifan Lokal, Warisan Leluhur untuk Persatuan Bangsa", "Energi untuk Masa Depan", "Mengembara di Jagat Raya"]'::jsonb),
  ('pp', 'pp-2023', 'uts-ganjil', '["Belajar Pancasila dengan Menyenangkan", "Mengamalkan Pancasila untuk Kebahagiaan Bersama"]'::jsonb),
  ('pp', 'pp-2023', 'uas-ganjil', '["Belajar Pancasila dengan Menyenangkan", "Mengamalkan Pancasila untuk Kebahagiaan Bersama", "Mengenal Norma, Hak, dan Kewajiban dalam Kehidupan Berbangsa dan Bernegara", "Belajar Bermusyawarah"]'::jsonb),
  ('pp', 'pp-2023', 'uts-genap', '["Menghormati Perbedaan Budaya dan Agama dalam Kehidupan Sehari-hari", "Provinsiku Bagian dari Wilayah Negara Kesatuan Republik Indonesia"]'::jsonb),
  ('pp', 'pp-2023', 'uas-genap', '["Menghormati Perbedaan Budaya dan Agama dalam Kehidupan Sehari-hari", "Provinsiku Bagian dari Wilayah Negara Kesatuan Republik Indonesia", "Menjaga Persatuan dan Kesatuan dengan Gotong Royong"]'::jsonb),
  ('inggris', 'inggris-nusantara-2024', 'uts-ganjil', '["Healthy Vegetables", "Our Hygiene Habits"]'::jsonb),
  ('inggris', 'inggris-nusantara-2024', 'uas-ganjil', '["Healthy Vegetables", "Our Hygiene Habits", "A Trip to the Zoo"]'::jsonb),
  ('inggris', 'inggris-nusantara-2024', 'uts-genap', '["Let''s Play!", "Having Fun in Our After-School Club"]'::jsonb),
  ('inggris', 'inggris-nusantara-2024', 'uas-genap', '["Let''s Play!", "Having Fun in Our After-School Club", "Our School Project"]'::jsonb),
  ('pai', 'pai-2022', 'uts-ganjil', '["Belajar Al-Qur''an dan Hadis", "Allah Swt. Maha Segalanya", "Hidup Damai dengan Saling Memaafkan"]'::jsonb),
  ('pai', 'pai-2022', 'uas-ganjil', '["Belajar Al-Qur''an dan Hadis", "Allah Swt. Maha Segalanya", "Hidup Damai dengan Saling Memaafkan", "Hukum Halal dan Haram", "Jasa Khulafaurrasyidin untuk Dunia"]'::jsonb),
  ('pai', 'pai-2022', 'uts-genap', '["Mengaji Al-Qur''an Surah Al-A''la", "Indahnya Ketetapan Allah", "Peduli Lingkungan"]'::jsonb),
  ('pai', 'pai-2022', 'uas-genap', '["Mengaji Al-Qur''an Surah Al-A''la", "Indahnya Ketetapan Allah", "Peduli Lingkungan", "Mengamalkan Puasa Sunah", "Meneladani Jasa Khalifah Usman Bin Affan dan Ali Bin Abi Talib"]'::jsonb),
  ('pjok', 'pjok-rev2025', 'uts-ganjil', '["Jago Bergerak: Taktik Juara", "Sahabat Lapangan: Serunya Main Adil dan Kompak!"]'::jsonb),
  ('pjok', 'pjok-rev2025', 'uas-ganjil', '["Jago Bergerak: Taktik Juara", "Sahabat Lapangan: Serunya Main Adil dan Kompak!", "Energi Super: Rahasia Tubuh Sehat dan Kuat"]'::jsonb),
  ('pjok', 'pjok-rev2025', 'uts-genap', '["Makanan Sehat: Bahan Bakar untuk Bergerak"]'::jsonb),
  ('pjok', 'pjok-rev2025', 'uas-genap', '["Makanan Sehat: Bahan Bakar untuk Bergerak", "Pahlawan Cilik: Siap Menolong dan Jaga Diri"]'::jsonb);
COMMIT;
