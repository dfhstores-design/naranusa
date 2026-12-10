// src/app/api/exec/route.ts
import { NextResponse } from 'next/server';
import { authHandlers, type AuthAction } from '@/lib/server/handlers/auth';
import { latihanHandlers, type LatihanAction } from '@/lib/server/handlers/latihan';
import { latihanK6Handlers, type LatihanK6Action } from '@/lib/server/handlers/latihan-k6';
import { latihanIntiHandlers, type LatihanIntiAction } from '@/lib/server/handlers/latihan-inti';
import { tkaHandlers, type TkaAction } from '@/lib/server/handlers/tka';
import { langgananHandlers, type LanggananAction } from '@/lib/server/handlers/langganan';
import { tandaiHandlers, type TandaiAction } from '@/lib/server/handlers/tandai';
import { adminSoalHandlers, type AdminSoalAction } from '@/lib/server/handlers/admin-soal';
import { adminAkunHandlers, type AdminAkunAction } from '@/lib/server/handlers/admin-akun';
import { err, type ApiEnvelope } from '@/lib/server/errors';

type Action = AuthAction | LatihanAction | LatihanK6Action | LatihanIntiAction | TkaAction | TandaiAction | AdminSoalAction | AdminAkunAction | LanggananAction;

const handlers: Record<string, (b: Record<string, unknown>) => Promise<ApiEnvelope>> = {
  ...authHandlers,
  ...latihanHandlers,
  ...latihanK6Handlers,
  ...latihanIntiHandlers,
  ...tkaHandlers,
  ...tandaiHandlers,
  ...adminSoalHandlers,
  ...adminAkunHandlers,
  ...langgananHandlers,
};

export const runtime = 'nodejs';

export async function POST(req: Request): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(err('BAD_REQUEST', 'Badan permintaan bukan JSON yang valid.'));
  }
  const action = typeof body?.action === 'string' ? body.action : '';
  const handler = handlers[action as Action];
  if (!handler) {
    return NextResponse.json(err('BAD_REQUEST', 'action tidak dikenal.'));
  }
  try {
    const hasil = await handler(body);
    return NextResponse.json(hasil);
  } catch (e) {
    console.error('api/exec', action, e instanceof Error ? e.message : String(e));
    return NextResponse.json(err('INTERNAL', 'Terjadi kesalahan di server. Coba lagi.'));
  }
}
