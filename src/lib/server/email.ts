export const EMAIL_PROVIDER_BELUM_DIKONFIGURASI = 'EMAIL_PROVIDER_BELUM_DIKONFIGURASI';

export interface EmailProvider {
  sendVerificationEmail(p: { to: string; nama: string; tautan: string }): Promise<{ ok: boolean; error?: string }>;
  sendPasswordResetEmail(p: { to: string; nama: string; tautan: string }): Promise<{ ok: boolean; error?: string }>;
  sendNotifikasiPendaftarBaru(p: {
    username: string;
    nama: string;
    email: string;
    noHp?: string | null;
    jumlahAnak: number;
    waktuDaftar: Date | string;
  }): Promise<{ ok: boolean; error?: string }>;
  sendNotifikasiPembayaran(p: {
    namaPembeli: string | null;
    emailPembeli: string | null;
    produk: string | null;
    jumlahBayar: number | null;
    utmContent: string | null;
  }): Promise<{ ok: boolean; error?: string }>;
  sendLanggananAktif(p: {
    to: string;
    namaWali: string;
    usernameAnak: string;
    jenjang: string;
    paketLabel: string;
    habisPada: Date | string;
  }): Promise<{ ok: boolean; error?: string }>;
  sendPengingatLangganan(p: {
    to: string;
    namaWali: string;
    usernameAnak: string;
    jenjang: string;
    habisPada: Date | string;
  }): Promise<{ ok: boolean; error?: string }>;
}

export class ResendStubProvider implements EmailProvider {
  async sendVerificationEmail(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
  }

  async sendPasswordResetEmail(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
  }

  async sendNotifikasiPendaftarBaru(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
  }

  async sendNotifikasiPembayaran(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
  }

  async sendLanggananAktif(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
  }

  async sendPengingatLangganan(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
  }
}

type HasilKirimEmail = { ok: boolean; error?: string };

function escapeHtml(nilai: string | null | undefined): string {
  return String(nilai ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatWaktuWib(waktu: Date | string): string {
  const tanggal = waktu instanceof Date ? waktu : new Date(waktu);
  const parts = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(tanggal);
  const ambil = (tipe: string) => parts.find((bagian) => bagian.type === tipe)?.value ?? '';
  let jam = ambil('hour');
  if (jam === '24') jam = '00';
  return `${ambil('day')} ${ambil('month')} ${ambil('year')} ${jam}:${ambil('minute')} WIB`;
}

function formatRupiah(nilai: number | null | undefined): string {
  if (nilai === null || nilai === undefined) return 'tidak tercatat';
  const angka = Number(nilai);
  if (!Number.isFinite(angka)) return 'tidak tercatat';
  return `Rp${Math.round(angka).toLocaleString('id-ID')}`;
}

export class ResendProvider implements EmailProvider {
  async sendVerificationEmail(p: { to: string; nama: string; tautan: string }): Promise<HasilKirimEmail> {
    const namaHtml = escapeHtml(p.nama);
    const tautanHtml = escapeHtml(p.tautan);
    const subject = 'Verifikasi email Anda — NaraNusa';
    const text = [
      `Halo ${p.nama},`,
      '',
      'Terima kasih telah mendaftar di NaraNusa. Silakan verifikasi email Anda dengan membuka tautan berikut:',
      p.tautan,
      '',
      'Tautan berlaku 1 jam.',
      'Kalau Anda tidak mendaftar, abaikan email ini.',
      'Pengingat: cek folder spam/promosi bila email ini tidak terlihat di kotak masuk.',
      '',
      'Salam,',
      'NaraNusa',
    ].join('\n');
    const html = [
      `<p>Halo ${namaHtml},</p>`,
      '<p>Terima kasih telah mendaftar di NaraNusa. Silakan verifikasi email Anda dengan membuka tautan berikut:</p>',
      `<p><a href="${tautanHtml}">Verifikasi email</a></p>`,
      '<p>Tautan berlaku 1 jam.</p>',
      '<p>Kalau Anda tidak mendaftar, abaikan email ini.</p>',
      '<p>Pengingat: cek folder spam/promosi bila email ini tidak terlihat di kotak masuk.</p>',
      '<p>Salam,<br>NaraNusa</p>',
    ].join('\n');
    return this.kirim({ to: p.to, subject, html, text });
  }

  async sendPasswordResetEmail(p: { to: string; nama: string; tautan: string }): Promise<HasilKirimEmail> {
    const namaHtml = escapeHtml(p.nama);
    const tautanHtml = escapeHtml(p.tautan);
    const subject = 'Reset kata sandi — NaraNusa';
    const text = [
      `Halo ${p.nama},`,
      '',
      'Kami menerima permintaan untuk mereset kata sandi akun NaraNusa Anda. Silakan buka tautan berikut:',
      p.tautan,
      '',
      'Tautan berlaku 1 jam.',
      'Kalau Anda tidak meminta reset, abaikan email ini.',
      '',
      'Salam,',
      'NaraNusa',
    ].join('\n');
    const html = [
      `<p>Halo ${namaHtml},</p>`,
      '<p>Kami menerima permintaan untuk mereset kata sandi akun NaraNusa Anda. Silakan buka tautan berikut:</p>',
      `<p><a href="${tautanHtml}">Reset kata sandi</a></p>`,
      '<p>Tautan berlaku 1 jam.</p>',
      '<p>Kalau Anda tidak meminta reset, abaikan email ini.</p>',
      '<p>Salam,<br>NaraNusa</p>',
    ].join('\n');
    return this.kirim({ to: p.to, subject, html, text });
  }

  async sendNotifikasiPendaftarBaru(p: {
    username: string;
    nama: string;
    email: string;
    noHp?: string | null;
    jumlahAnak: number;
    waktuDaftar: Date | string;
  }): Promise<HasilKirimEmail> {
    const keAdmin = (process.env.NOTIFIKASI_EMAIL_ANDRI ?? '').trim() || 'dfhstores@gmail.com';
    const username = p.username;
    const nama = p.nama;
    const email = p.email;
    const noHp = p.noHp && String(p.noHp).trim() !== '' ? String(p.noHp) : 'tidak diisi';
    const jumlahAnak = String(p.jumlahAnak);
    const waktu = formatWaktuWib(p.waktuDaftar);
    const subject = `Pendaftar baru NaraNusa: ${nama} (${username})`;

    const usernameHtml = escapeHtml(username);
    const namaHtml = escapeHtml(nama);
    const emailHtml = escapeHtml(email);
    const noHpHtml = escapeHtml(noHp);
    const jumlahAnakHtml = escapeHtml(jumlahAnak);
    const waktuHtml = escapeHtml(waktu);

    const text = [
      'Pendaftar baru NaraNusa',
      '',
      `Nama wali: ${nama}`,
      `Username wali: ${username}`,
      `Email: ${email}`,
      `Nomor HP: ${noHp}`,
      `Jumlah anak: ${jumlahAnak}`,
      `Waktu daftar: ${waktu}`,
    ].join('\n');
    const html = [
      '<p>Pendaftar baru NaraNusa</p>',
      `<p>Nama wali: ${namaHtml}<br>Username wali: ${usernameHtml}<br>Email: ${emailHtml}<br>Nomor HP: ${noHpHtml}<br>Jumlah anak: ${jumlahAnakHtml}<br>Waktu daftar: ${waktuHtml}</p>`,
    ].join('\n');

    return this.kirim({ to: keAdmin, subject, html, text });
  }

  async sendNotifikasiPembayaran(p: {
    namaPembeli: string | null;
    emailPembeli: string | null;
    produk: string | null;
    jumlahBayar: number | null;
    utmContent: string | null;
  }): Promise<HasilKirimEmail> {
    const keAdmin = (process.env.NOTIFIKASI_EMAIL_ANDRI ?? '').trim() || 'dfhstores@gmail.com';
    const namaPembeli = p.namaPembeli && String(p.namaPembeli).trim() !== '' ? String(p.namaPembeli) : 'tidak tercatat';
    const emailPembeli = p.emailPembeli && String(p.emailPembeli).trim() !== '' ? String(p.emailPembeli) : 'tidak tercatat';
    const produk = p.produk && String(p.produk).trim() !== '' ? String(p.produk) : 'produk tidak tercatat';
    const jumlahBayar = formatRupiah(p.jumlahBayar);
    const kodeRujukan = p.utmContent && String(p.utmContent).trim() !== '' ? String(p.utmContent) : 'tidak ada';
    const subject = `Pembayaran masuk NaraNusa: ${produk}`;

    const namaPembeliHtml = escapeHtml(namaPembeli);
    const emailPembeliHtml = escapeHtml(emailPembeli);
    const produkHtml = escapeHtml(produk);
    const jumlahBayarHtml = escapeHtml(jumlahBayar);
    const kodeRujukanHtml = escapeHtml(kodeRujukan);

    const text = [
      'Pembayaran masuk NaraNusa',
      '',
      `Nama pembeli: ${namaPembeli}`,
      `Email pembeli: ${emailPembeli}`,
      `Produk: ${produk}`,
      `Jumlah bayar: ${jumlahBayar}`,
      `Kode rujukan: ${kodeRujukan}`,
      '',
      'Aktivasi langganan dilakukan manual lewat layar admin NaraNusa.',
    ].join('\n');
    const html = [
      '<p>Pembayaran masuk NaraNusa</p>',
      `<p>Nama pembeli: ${namaPembeliHtml}<br>Email pembeli: ${emailPembeliHtml}<br>Produk: ${produkHtml}<br>Jumlah bayar: ${jumlahBayarHtml}<br>Kode rujukan: ${kodeRujukanHtml}</p>`,
      '<p>Aktivasi langganan dilakukan manual lewat layar admin NaraNusa.</p>',
    ].join('\n');

    return this.kirim({ to: keAdmin, subject, html, text });
  }

  async sendLanggananAktif(p: {
    to: string;
    namaWali: string;
    usernameAnak: string;
    jenjang: string;
    paketLabel: string;
    habisPada: Date | string;
  }): Promise<HasilKirimEmail> {
    const subject = 'Langganan NaraNusa aktif';
    const nomorKelas = String(p.jenjang ?? '').replace(/[^0-9]/g, '');
    const labelKelas = nomorKelas !== '' ? `Kelas ${nomorKelas}` : 'kelas tidak tercatat';
    const berlakuSampai = formatWaktuWib(p.habisPada);

    const namaWaliHtml = escapeHtml(p.namaWali);
    const usernameAnakHtml = escapeHtml(p.usernameAnak);
    const jenjangHtml = escapeHtml(labelKelas);
    const paketLabelHtml = escapeHtml(p.paketLabel);
    const berlakuSampaiHtml = escapeHtml(berlakuSampai);

    const text = [
      `Halo ${p.namaWali},`,
      '',
      `Langganan NaraNusa untuk anak Anda (${p.usernameAnak}) ${labelKelas} sudah aktif.`,
      `Paket: ${p.paketLabel}`,
      `Berlaku sampai: ${berlakuSampai}`,
      '',
      'Terima kasih telah mempercayakan belajar anak kepada NaraNusa.',
      '',
      'Salam,',
      'NaraNusa',
    ].join('\n');
    const html = [
      `<p>Halo ${namaWaliHtml},</p>`,
      `<p>Langganan NaraNusa untuk anak Anda (${usernameAnakHtml}) ${jenjangHtml} sudah aktif.</p>`,
      `<p>Paket: ${paketLabelHtml}<br>Berlaku sampai: ${berlakuSampaiHtml}</p>`,
      '<p>Terima kasih telah mempercayakan belajar anak kepada NaraNusa.</p>',
      '<p>Salam,<br>NaraNusa</p>',
    ].join('\n');

    return this.kirim({ to: p.to, subject, html, text });
  }

  async sendPengingatLangganan(p: {
    to: string;
    namaWali: string;
    usernameAnak: string;
    jenjang: string;
    habisPada: Date | string;
  }): Promise<HasilKirimEmail> {
    const subject = 'Langganan NaraNusa habis dalam 3 hari';
    const nomorKelas = String(p.jenjang ?? '').replace(/[^0-9]/g, '');
    const labelKelas = nomorKelas !== '' ? `Kelas ${nomorKelas}` : 'kelas tidak tercatat';
    const habisPada = formatWaktuWib(p.habisPada);

    const namaWaliHtml = escapeHtml(p.namaWali);
    const usernameAnakHtml = escapeHtml(p.usernameAnak);
    const jenjangHtml = escapeHtml(labelKelas);
    const habisPadaHtml = escapeHtml(habisPada);

    const text = [
      `Halo ${p.namaWali},`,
      '',
      `Langganan NaraNusa untuk anak Anda (${p.usernameAnak}) ${labelKelas} akan habis pada ${habisPada}.`,
      '',
      'Untuk melanjutkan belajar tanpa jeda, Anda bisa memperpanjang lewat layar Langganan di aplikasi NaraNusa.',
      'Progres belajar anak Anda tetap tersimpan.',
      '',
      'Salam,',
      'NaraNusa',
    ].join('\n');
    const html = [
      `<p>Halo ${namaWaliHtml},</p>`,
      `<p>Langganan NaraNusa untuk anak Anda (${usernameAnakHtml}) ${jenjangHtml} akan habis pada ${habisPadaHtml}.</p>`,
      '<p>Untuk melanjutkan belajar tanpa jeda, Anda bisa memperpanjang lewat layar Langganan di aplikasi NaraNusa.</p>',
      '<p>Progres belajar anak Anda tetap tersimpan.</p>',
      '<p>Salam,<br>NaraNusa</p>',
    ].join('\n');

    return this.kirim({ to: p.to, subject, html, text });
  }

  private async kirim(p: { to: string; subject: string; html: string; text: string }): Promise<HasilKirimEmail> {
    const apiKey = (process.env.RESEND_API_KEY ?? '').trim();
    if (!apiKey) {
      return { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
    }
    const pengirim = (process.env.EMAIL_PENGIRIM ?? '').trim() || 'NaraNusa <noreply@mail.liberkamu.org>';
    try {
      const respons = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: pengirim,
          to: [p.to],
          subject: p.subject,
          html: p.html,
          text: p.text,
        }),
      });
      if (!respons.ok) {
        return { ok: false, error: 'RESEND_GAGAL' };
      }
      const data = (await respons.json().catch(() => null)) as { id?: unknown } | null;
      if (!data || typeof data.id !== 'string') {
        return { ok: false, error: 'RESEND_GAGAL' };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'RESEND_GAGAL' };
    }
  }
}

let providerPengganti: EmailProvider | null = null;

export function getEmailProvider(): EmailProvider {
  if (providerPengganti) return providerPengganti;
  if ((process.env.RESEND_API_KEY ?? '').trim() !== '') return new ResendProvider();
  return new ResendStubProvider();
}

/** Khusus tes. Jangan dipakai di kode produksi. */
export function __setEmailProviderForTest(provider: EmailProvider | null): void {
  providerPengganti = provider;
}

export function getAppOrigin(): string {
  const dariEnv = process.env.NARANUSA_APP_URL?.trim();
  if (dariEnv) return dariEnv.replace(/\/+$/, '');
  return 'https://dfhstores-design.github.io/naranusa';
}

export function buatTautanVerifikasi(token: string): string {
  return `${getAppOrigin()}/verifikasi/?token=${encodeURIComponent(token)}`;
}

export function buatTautanReset(token: string): string {
  return `${getAppOrigin()}/lupa-password/?token=${encodeURIComponent(token)}`;
}
