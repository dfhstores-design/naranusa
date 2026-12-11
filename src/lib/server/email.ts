export const EMAIL_PROVIDER_BELUM_DIKONFIGURASI = 'EMAIL_PROVIDER_BELUM_DIKONFIGURASI';

export interface EmailProvider {
  sendVerificationEmail(p: { to: string; nama: string; tautan: string }): Promise<{ ok: boolean; error?: string }>;
  sendPasswordResetEmail(p: { to: string; nama: string; tautan: string }): Promise<{ ok: boolean; error?: string }>;
}

/**
 * Stub Slice 2A. TIDAK mengirim email dan TIDAK memanggil HTTP apa pun.
 * Implementasi Resend asli adalah Slice 2B.
 */
export class ResendStubProvider implements EmailProvider {
  async sendVerificationEmail(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
  }

  async sendPasswordResetEmail(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: EMAIL_PROVIDER_BELUM_DIKONFIGURASI };
  }
}

let providerAktif: EmailProvider = new ResendStubProvider();

export function getEmailProvider(): EmailProvider {
  return providerAktif;
}

/** Khusus tes. Jangan dipakai di kode produksi. */
export function __setEmailProviderForTest(provider: EmailProvider | null): void {
  providerAktif = provider ?? new ResendStubProvider();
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
