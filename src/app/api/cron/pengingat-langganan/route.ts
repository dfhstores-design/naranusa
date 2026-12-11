import { NextResponse } from 'next/server';
import { jalankanPengingatH3 } from '@/lib/server/handlers/langganan';

export const runtime = 'nodejs';
// force-static wajib agar build ekspor statis (GitHub Pages) lolos;
// di server (Vercel) route ini tetap dinamis karena membaca header.
export const dynamic = 'force-static';

export async function GET(request: Request) {
  try {
    const secret = process.env.CRON_SECRET?.trim();

    if (!secret) {
      return NextResponse.json({ ok: false }, { status: 503 });
    }

    if (request.headers.get('authorization') !== `Bearer ${secret}`) {
      return NextResponse.json({ ok: false }, { status: 401 });
    }

    const hasil = await jalankanPengingatH3();

    return NextResponse.json({ ok: true, ...hasil });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
