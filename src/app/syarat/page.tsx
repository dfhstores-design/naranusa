import Image from "next/image";

import Link from "next/link";
import "@fontsource-variable/nunito";
import { CharacterArt } from "@/components/character-art";
import { SceneBanner } from "@/components/scene-banner";
import "@/components/mockup.css";

// Syarat dan Ketentuan NaraNusa — isi dari draf yang DISETUJUI Andri (ronde 10,
// 11 Des 2026). Verbatim kecuali §7 jalur komunitas yang ditulis ulang mengikuti
// revisi §6.7 (lihat "Perubahan dari draf" di catatan Slice 2A). Angka harga di
// §3 adalah isi draf yang disetujui; aturan "jangan hardcode harga" berlaku
// untuk KODE, bukan isi draf.
export default function SyaratPage() {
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
        <div className="login-art-copy"><h1>Syarat dan Ketentuan</h1><p>Aturan memakai NaraNusa untuk wali dan anak.</p></div>
      </section>
      <section className="login-form-side" aria-labelledby="syarat-heading">
        <div className="login-card">
          <h2 id="syarat-heading">Syarat dan Ketentuan NaraNusa</h2>
          <p className="muted"><strong>Berlaku sejak:</strong> tanggal peluncuran versi publik (diisi saat publik).<br /><strong>Versi:</strong> 1.0.</p>

          <h3>1. Tentang layanan</h3>
          <p>NaraNusa adalah aplikasi belajar untuk anak Sekolah Dasar — semua jenjang, Kelas 1 sampai Kelas 6 (Kurikulum Merdeka). Saat ini Kelas 4 sudah lengkap dan Kelas 6 sedang dilengkapi; jenjang lain menyusul. Layanan meliputi latihan soal per bab dan topik, latihan custom, UTS, UAS, dan simulasi TKA.</p>
          <ul>
            <li><strong>Latihan utama gratis</strong>: latihan biasa per bab/topik bisa dipakai tanpa berlangganan.</li>
            <li><strong>Fitur berbayar</strong>: latihan custom (PH), UTS, UAS, dan TKA.</li>
          </ul>
          <p>Dengan mendaftar dan memakai NaraNusa, wali menyetujui syarat dan ketentuan ini serta Kebijakan Privasi NaraNusa.</p>

          <h3>2. Akun</h3>
          <p><strong>Akun wali</strong></p>
          <ul>
            <li>Yang mendaftar adalah <strong>orang tua/wali</strong>. Anak tidak bisa mendaftar sendiri dan tidak bisa membeli untuk dirinya sendiri.</li>
            <li>Wali wajib mengisi nama dan email yang benar; nomor HP bersifat opsional.</li>
            <li>Password wali: minimal <strong>8 karakter</strong>, kombinasi angka + huruf + simbol, tanpa spasi.</li>
            <li>Username harus unik (tidak boleh sama dengan yang sudah terdaftar).</li>
          </ul>
          <p><strong>Akun anak</strong></p>
          <ul>
            <li>Akun anak <strong>dibuatkan oleh wali</strong> dari dalam akun wali. Satu wali boleh membuat akun untuk beberapa anak (tanpa batas jumlah anak).</li>
            <li>Username anak harus unik.</li>
            <li>Password anak: minimal <strong>6 karakter</strong>, kombinasi angka + huruf + simbol, tanpa spasi.</li>
            <li>Wali bertanggung jawab atas akun anaknya, termasuk menjaga password anak dan mengelola perangkat keluarga yang dipakai anak untuk login.</li>
          </ul>
          <p><strong>Keamanan akun</strong></p>
          <ul>
            <li>Jangan bagikan password kepada orang di luar keluarga.</li>
            <li>Akun dikunci sementara setelah 5 kali gagal login.</li>
            <li>Wali bisa mereset password anak kapan saja dari dalam akun wali. Reset password wali dilakukan lewat tautan email (berlaku 1 jam, sekali pakai).</li>
            <li>Kalau wali menduga akunnya disalahgunakan, segera ganti password dan hubungi kami di dfhstores@gmail.com.</li>
          </ul>

          <h3>3. Langganan dan harga</h3>
          <p>Harga berlaku per anak per jenjang, dan dihitung per 30 hari:</p>
          <ul>
            <li><strong>Standar: Rp25.000 / 30 hari per anak per jenjang</strong> (Kelas 1–5, dan Kelas 6 tanpa TKA). Satu anak boleh berlangganan lebih dari satu jenjang.</li>
            <li><strong>Kelas 6 + TKA: Rp50.000 / 30 hari per anak.</strong></li>
            <li><strong>Tambahan 1 seat TKA: Rp25.000 / 30 hari per anak</strong> (TKA hanya dipakai Kelas 6).</li>
            <li><strong>Trial gratis 7 hari</strong>, 1 kali per anak per jenjang, aktif otomatis tanpa perlu diklaim.</li>
            <li><strong>Masa tenggang 3 hari</strong> setelah masa aktif habis.</li>
            <li><strong>Paket 90 hari:</strong> standar Rp65.000; Kelas 6 + TKA Rp135.000.</li>
            <li><strong>Upgrade Kelas 6 standar ke TKA:</strong> bayar selisih Rp25.000; masa aktif tetap (tidak diperpanjang).</li>
          </ul>
          <p>Harga dapat berubah. Harga yang berlaku adalah harga saat wali membayar. Perubahan harga tidak mengubah masa aktif langganan yang sudah dibayar.</p>

          <h3>4. Pembayaran dan aktivasi</h3>
          <ul>
            <li>Pembayaran melalui <strong>Lynk.id</strong>: QRIS, Virtual Account bank, e-wallet (GoPay, OVO, DANA, ShopeePay), dan retail (Alfamart, Indomaret).</li>
            <li><strong>Aktivasi dilakukan manual oleh admin.</strong> Masa aktif 30 hari dihitung dari <strong>tanggal aktivasi</strong>, bukan tanggal bayar.</li>
            <li>Target layanan: aktivasi <strong>kurang dari 24 jam</strong> setelah pembayaran diterima.</li>
            <li>Wali menerima <strong>email saat langganan aktif</strong> dan <strong>pengingat 3 hari sebelum masa aktif habis</strong> (H-3).</li>
            <li><strong>Tidak ada auto-debit.</strong> Perpanjangan dilakukan dengan membayar lagi.</li>
            <li><strong>Refund:</strong> tidak ada refund setelah aktivasi. <strong>Refund penuh</strong> kalau aktivasi belum dilakukan.</li>
          </ul>

          <h3>5. Mode demo</h3>
          <ul>
            <li>Siapa pun bisa memakai <strong>mode demo tanpa login dan tanpa akun</strong>.</li>
            <li>Pengunjung memilih satu jenjang (untuk saat ini: Kelas 4 atau Kelas 6) dan mengerjakan <strong>set latihan demo yang sudah dikunci</strong>: 5 soal per mapel, per ujian, per TKA, dan per mode lainnya.</li>
            <li>Jawaban demo <strong>hanya diproses di perangkat pengunjung</strong>: nilai keluar dan bisa diulang berkali-kali, tetapi tidak ada jawaban atau progres yang dikirim ke server dan tidak ada yang tersimpan.</li>
            <li>Mode demo tidak mengumpulkan data pribadi apa pun.</li>
            <li>Fitur premium tampil terkunci di mode demo; untuk membukanya, daftar sebagai wali dan berlangganan.</li>
          </ul>

          <h3>6. Akun pilot/pendiri</h3>
          <p>Akun lama (iko, kk-iko, ayah-iko, dan akun yang dibuat admin/guru sebelum versi publik) menjadi akun <strong>&ldquo;pilot/pendiri&rdquo;</strong>: semua fitur semua jenjang tetap terbuka, plus lencana khusus di profil. Status ini tidak berubah oleh syarat dan ketentuan ini.</p>
          <p>Admin dapat membuka fitur premium secara manual untuk pengguna tertentu, dengan pencatatan.</p>

          <h3>7. Jalur komunitas (Yayasan LiberKamu)</h3>
          <ul>
            <li>Anak-anak komunitas belajar <strong>gratis</strong>, terhubung ke guru relawan (program Yayasan LiberKamu).</li>
            <li>Akun anak komunitas dibuat oleh wali sendiri lewat pendaftaran publik. Wali mengajukan akunnya ke yayasan di dalam aplikasi; yayasan melakukan screening di luar aplikasi, lalu pengelola menyetujui di layar admin. Setelah disetujui, semua anak di bawah akun wali itu mendapat akses premium komunitas.</li>
            <li>Guru relawan <strong>ditunjuk dan ditautkan oleh admin</strong>. Mereka hanya bisa memantau progres anak yang tertaut kepada mereka; tidak bisa membuat akun anak.</li>
            <li>Semua jenjang dan semua fitur terbuka untuk anak komunitas.</li>
            <li>Ketentuan langganan fitur guru untuk yayasan ditentukan saat program komunitas berjalan.</li>
          </ul>

          <h3>8. Fitur guru</h3>
          <ul>
            <li>Di versi publik, peran guru <strong>tidak ditampilkan</strong>. Fitur guru adalah fitur <strong>berlangganan untuk sekolah/komunitas</strong>; harga ditentukan di luar versi publik.</li>
            <li>Akun guru lama tetap ada, tetapi <strong>tidak bisa lagi membuat akun murid</strong>; hanya bisa memantau murid yang sudah tertaut.</li>
          </ul>

          <h3>9. Penggunaan yang wajar</h3>
          <p>Pengguna wajib:</p>
          <ul>
            <li>Memakai NaraNusa untuk belajar, bukan untuk tujuan lain.</li>
            <li>Tidak mencoba mengakses akun atau data pengguna lain.</li>
            <li>Tidak menyalin, menyebarluaskan, atau memperjualbelikan bank soal dan konten NaraNusa.</li>
            <li>Tidak menyalahgunakan trial gratis atau mode demo (misalnya membuat banyak akun untuk mengulang trial).</li>
            <li>Tidak memakai layanan dengan cara yang merusak, membebani, atau mengganggu sistem.</li>
          </ul>
          <p>Pelanggaran dapat berakibat peringatan, penangguhan, atau penutupan akun, dengan atau tanpa refund sesuai §4.</p>

          <h3>10. Konten dan hak kekayaan intelektual</h3>
          <p>Soal, materi, dan seluruh konten NaraNusa adalah milik NaraNusa (atau pemberi lisensinya). Wali dan anak boleh memakainya untuk belajar pribadi. Dilarang menyalin, menyebarluaskan, atau memakai konten untuk keperluan komersial tanpa izin tertulis.</p>

          <h3>11. Ketersediaan layanan</h3>
          <p>Kami berusaha menjaga layanan tetap tersedia, tetapi tidak menjamin layanan tanpa gangguan. Pemeliharaan, perbaikan, atau keadaan di luar kendali kami dapat menyebabkan layanan tidak dapat diakses sementara. Fitur dan konten dapat berubah seiring pengembangan aplikasi.</p>

          <h3>12. Batasan tanggung jawab</h3>
          <p>NaraNusa disediakan untuk membantu belajar. Kami tidak menjamin hasil belajar, nilai ujian, atau kelulusan tertentu. Tanggung jawab kami atas langganan berbayar terbatas pada biaya langganan yang telah dibayar wali untuk periode berjalan.</p>

          <h3>13. Penutupan akun</h3>
          <ul>
            <li>Wali bisa menghapus akun anak atau akunnya sendiri dari dalam akun (penghapusan akun anak juga berlaku saat wali menarik persetujuan — lihat Kebijakan Privasi §4).</li>
            <li>Kami dapat menangguhkan atau menutup akun yang melanggar syarat ini (§9). Langganan yang sudah aktif mengikuti aturan refund di §4.</li>
          </ul>

          <h3>14. Perubahan syarat dan ketentuan</h3>
          <p>Kalau syarat dan ketentuan ini berubah, kami akan memberitahukannya lewat email kepada wali <strong>sebelum</strong> perubahan berlaku. Dengan terus memakai NaraNusa setelah perubahan berlaku, wali dianggap menyetujui versi yang baru.</p>

          <h3>15. Hukum yang berlaku dan penyelesaian sengketa</h3>
          <p>Syarat dan ketentuan ini tunduk pada <strong>hukum Indonesia</strong>. Sengketa diselesaikan secara musyawarah terlebih dahulu; jika tidak tercapai, melalui pengadilan yang berwenang di Indonesia.</p>

          <h3>16. Kontak</h3>
          <p>Pertanyaan soal layanan, langganan, atau syarat dan ketentuan ini:</p>
          <ul>
            <li>Email: dfhstores@gmail.com</li>
            <li>Subjek email: &ldquo;NaraNusa — Syarat dan Ketentuan&rdquo;</li>
          </ul>
          <p className="privacy-note">Lihat juga <Link href="/privasi/">Kebijakan Privasi</Link>. Belum punya akun? <Link href="/daftar/">Daftar sebagai wali</Link>.</p>
        </div>
      </section>
    </main>
  );
}
