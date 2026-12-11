import Image from "next/image";

import Link from "next/link";
import "@fontsource-variable/nunito";
import { CharacterArt } from "@/components/character-art";
import { SceneBanner } from "@/components/scene-banner";
import "@/components/mockup.css";

// Kebijakan Privasi NaraNusa — isi dari draf yang DISETUJUI Andri (ronde 10,
// 11 Des 2026). Verbatim kecuali paragraf komunitas di §4 yang ditulis ulang
// mengikuti revisi §6.7 (lihat "Perubahan dari draf" di catatan Slice 2A).
export default function PrivasiPage() {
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
        <div className="login-art-copy"><h1>Kebijakan Privasi</h1><p>Bagaimana NaraNusa menjaga data wali dan anak.</p></div>
      </section>
      <section className="login-form-side" aria-labelledby="privasi-heading">
        <div className="login-card">
          <h2 id="privasi-heading">Kebijakan Privasi NaraNusa</h2>
          <p className="muted"><strong>Berlaku sejak:</strong> tanggal peluncuran versi publik (diisi saat publik).<br /><strong>Versi:</strong> 1.0.</p>

          <h3>1. Siapa kami</h3>
          <p>NaraNusa adalah aplikasi belajar gratis untuk anak Sekolah Dasar — semua jenjang, Kelas 1 sampai Kelas 6 (Kurikulum Merdeka), dikelola oleh Andriono Hernandy. Saat ini Kelas 4 sudah lengkap dan Kelas 6 sedang dilengkapi; jenjang lain menyusul.</p>
          <p>Pengendali data: NaraNusa.<br />Kontak soal data pribadi: dfhstores@gmail.com.</p>

          <h3>2. Data yang kami kumpulkan</h3>
          <p><strong>Data wali (orang tua/wali)</strong></p>
          <ul>
            <li><strong>Nama</strong> — identitas akun dan sapaan.</li>
            <li><strong>Email</strong> — verifikasi akun, reset password, dan info langganan.</li>
            <li><strong>Nomor HP (opsional)</strong> — kontak cadangan dan pemulihan akun, hanya kalau wali mengisinya.</li>
          </ul>
          <p><strong>Data anak</strong></p>
          <ul>
            <li>Username (dipilih wali saat membuat akun anak).</li>
            <li>Password (dibuat wali; disimpan dalam bentuk ter-hash, bukan teks biasa).</li>
            <li>Jenjang/kelas (dipilih wali; menentukan konten yang tampil).</li>
            <li>Nama tampilan (opsional; bisa diubah anak sendiri).</li>
            <li>Progres belajar, jawaban latihan, dan soal yang ditandai sulit.</li>
          </ul>
          <p>Anak <strong>tidak</strong> punya email dan <strong>tidak</strong> punya nomor HP di sistem kami.</p>
          <p><strong>Yang TIDAK kami kumpulkan</strong></p>
          <p>Kami tidak mengumpulkan NIK, NISN, tanggal lahir lengkap, alamat rumah, foto, atau data biometrik — dari wali maupun anak. Prinsip kami: hanya yang diperlukan untuk belajar dan berlangganan.</p>
          <p><strong>Mode demo</strong></p>
          <p>Mode demo (masuk tanpa login) <strong>tidak mengumpulkan data pribadi apa pun</strong>. Jawaban demo hanya diproses di perangkat pengunjung dan tidak dikirim ke server kami.</p>

          <h3>3. Tujuan pemrosesan data</h3>
          <p>Kami memakai data di atas hanya untuk:</p>
          <ol>
            <li>Memverifikasi akun wali.</li>
            <li>Membuat dan mengelola akun anak.</li>
            <li>Mengatur langganan dan pembayaran.</li>
            <li>Mencatat dan menampilkan progres belajar anak.</li>
            <li>Memulihkan akun (reset password).</li>
            <li>Menghubungi wali soal akun dan langganannya.</li>
          </ol>
          <p>Kami <strong>tidak</strong> memakai data pribadi wali dan anak untuk iklan, dan <strong>tidak</strong> menjual atau membagikannya kepada pihak lain untuk keperluan pemasaran.</p>

          <h3>4. Data anak dan persetujuan orang tua/wali</h3>
          <p>Data anak adalah data pribadi spesifik menurut UU No. 27/2022 tentang Pelindungan Data Pribadi (Pasal 4), dan pemrosesannya wajib mendapat persetujuan orang tua/wali (Pasal 25). Karena itu:</p>
          <ul>
            <li><strong>Yang mendaftar adalah wali</strong>, bukan anak. Anak tidak bisa mendaftar sendiri.</li>
            <li>Wali <strong>mencetang persetujuan eksplisit</strong> (bukan centang otomatis) setelah membaca penjelasan singkat di form pendaftaran.</li>
            <li>Setiap persetujuan <strong>dicatat</strong>: siapa (akun wali), kapan, versi kebijakan yang disetujui, dan tujuan yang disetujui.</li>
            <li>Wali bisa <strong>menarik persetujuan kapan saja</strong> dari dalam akunnya. Penarikan berarti akun anak dan datanya <strong>dihapus</strong> (bukan hanya dinonaktifkan), setelah konfirmasi eksplisit dari wali.</li>
          </ul>
          <p>Untuk jalur komunitas (Yayasan LiberKamu), wali mendaftar sendiri lewat pendaftaran publik, lalu mengajukan akun walinya ke Yayasan LiberKamu di dalam aplikasi. Yayasan melakukan screening di luar aplikasi dan memberi tahu pengelola; pengelola yang menyetujui di layar admin. Yayasan dicatat sebagai komunitas/penjamin, bukan sebagai pihak yang mendaftarkan. Setelah disetujui, semua anak di bawah akun wali itu mendapat akses premium komunitas.</p>

          <h3>5. Penyimpanan dan transfer data</h3>
          <p>Data tersimpan di server Supabase yang berlokasi di <strong>Singapura</strong>. Dengan mendaftar, wali memahami dan menyetujui bahwa data disimpan di luar Indonesia (Singapura) untuk versi pertama layanan ini.</p>

          <h3>6. Pembagian data dengan pihak ketiga</h3>
          <p>Kami tidak membagikan data pribadi kepada pihak ketiga, kecuali:</p>
          <ul>
            <li><strong>Supabase</strong>, sebagai penyedia penyimpanan dan basis data kami.</li>
            <li><strong>Lynk.id dan mitra pembayarannya</strong>, hanya untuk memproses pembayaran langganan. NaraNusa <strong>tidak menerima dan tidak menyimpan</strong> nomor kartu atau detail pembayaran Anda — pembayaran diproses sepenuhnya oleh Lynk.id.</li>
          </ul>
          <p>Tidak ada pihak lain yang menerima data Anda.</p>

          <h3>7. Penyimpanan dan penghapusan data</h3>
          <ul>
            <li>Data akun disimpan selama akun aktif.</li>
            <li>Kalau wali menghapus akun anak (atau menarik persetujuan), data anak itu dihapus. Salinan cadangan (backup) ikut terhapus pada siklus cadangan berikutnya.</li>
            <li>Akun wali yang dihapus berarti seluruh akun anak di bawahnya ikut terhapus.</li>
          </ul>

          <h3>8. Hak Anda sebagai wali</h3>
          <p>Atas nama anak Anda, Anda berhak:</p>
          <ul>
            <li>Meminta <strong>salinan</strong> data anak.</li>
            <li>Meminta <strong>koreksi</strong> data yang salah.</li>
            <li>Meminta <strong>penghapusan</strong> data anak.</li>
            <li><strong>Menarik persetujuan</strong> kapan saja (lihat §4).</li>
          </ul>
          <p>Caranya: dari dalam akun wali, atau dengan menghubungi kami di dfhstores@gmail.com. Kami akan menindaklanjuti permintaan yang sah dalam waktu yang wajar.</p>

          <h3>9. Keamanan</h3>
          <ul>
            <li>Password disimpan dalam bentuk <strong>ter-hash</strong>; kami tidak menyimpan password dalam teks biasa.</li>
            <li>Sesi login memakai token yang ter-hash.</li>
            <li>Akun <strong>dikunci sementara setelah 5 kali gagal login</strong>.</li>
            <li>Akses admin hanya dipegang pengelola (Andri).</li>
          </ul>
          <p>Tidak ada sistem yang sepenuhnya kebal. Kalau terjadi kebocoran data, kami akan memberitahu wali yang terdampak sesuai kewajiban hukum yang berlaku.</p>

          <h3>10. Cookie dan penyimpanan lokal</h3>
          <p>Aplikasi menyimpan token sesi di perangkat Anda agar Anda tetap login. Kami <strong>tidak</strong> memakai cookie pelacak dan <strong>tidak</strong> memakai iklan. Mode demo tidak menyimpan data apa pun di server; jawaban demo hanya ada di perangkat Anda.</p>

          <h3>11. Guru dan guru relawan</h3>
          <ul>
            <li>Di versi publik, peran guru <strong>tidak ditampilkan</strong>. Fitur guru adalah fitur berlangganan untuk sekolah/komunitas.</li>
            <li>Guru relawan (jalur komunitas Yayasan LiberKamu) hanya bisa <strong>memantau progres anak yang sudah ditautkan oleh admin</strong> kepada mereka. Mereka tidak bisa membuat akun anak dan tidak bisa melihat data anak yang tidak tertaut kepada mereka.</li>
            <li>Akun guru lama tetap ada, tetapi tidak bisa lagi membuat akun murid; hanya memantau murid yang sudah tertaut.</li>
          </ul>

          <h3>12. Perubahan kebijakan ini</h3>
          <p>Kalau kebijakan ini berubah, kami akan memberitahukannya lewat email kepada wali <strong>sebelum</strong> perubahan berlaku, dan meminta persetujuan ulang bila perubahan itu menyangkut data anak. Versi dan tanggal berlaku selalu tercantum di atas halaman ini.</p>

          <h3>13. Kontak</h3>
          <p>Pertanyaan, permintaan, atau keluhan soal data pribadi:</p>
          <ul>
            <li>Email: dfhstores@gmail.com</li>
            <li>Subjek email: &ldquo;Privasi NaraNusa&rdquo;</li>
          </ul>
          <p className="privacy-note">Lihat juga <Link href="/syarat/">Syarat dan Ketentuan</Link>. Belum punya akun? <Link href="/daftar/">Daftar sebagai wali</Link>.</p>
        </div>
      </section>
    </main>
  );
}
