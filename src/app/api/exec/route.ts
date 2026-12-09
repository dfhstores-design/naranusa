import { NextResponse } from 'next/server';
import { authHandlers, type AuthAction } from '@/lib/server/handlers/auth';
import { err, type ApiEnvelope } from '@/lib/server/errors';

export const runtime = 'nodejs';

export async function POST(req: Request): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(err('BAD_REQUEST', 'Badan permintaan bukan JSON yang valid.'));
  }

  const action = typeof body?.action === 'string' ? body.action : '';
  const handler = (authHandlers as Record<string, (b: Record<string, unknown>) => Promise<ApiEnvelope>>)[action as AuthAction];
  if (!handler) {
    return NextResponse.json(err('BAD_REQUEST', 'action tidak dikenal.'));
  }

  try {
    const hasil = await handler(body);
    return NextResponse.json(hasil);
  } catch {
    return NextResponse.json(err('INTERNAL', 'Terjadi kesalahan di server. Coba lagi.'));
  }
}
