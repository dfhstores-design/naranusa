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
import { pendaftaranHandlers, type PendaftaranAction } from '@/lib/server/handlers/pendaftaran';
import { demoHandlers, type DemoAction } from '@/lib/server/handlers/demo';
import { err, type ApiEnvelope } from '@/lib/server/errors';

type Action = AuthAction | LatihanAction | LatihanK6Action | LatihanIntiAction | TkaAction | TandaiAction | AdminSoalAction | AdminAkunAction | LanggananAction | PendaftaranAction | DemoAction;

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
  ...pendaftaranHandlers,
  ...demoHandlers,
};

export const runtime = 'nodejs';

// CORS: frontend masih di GitHub Pages (dfhstores-design.github.io) selama
// migrasi/cutover/stabilisasi, sedangkan API ini di Vercel — tanpa header
// ini browser memblokir respons (fetch mode cors) dan semua panggilan API
// gagal NETWORK. Ditemukan saat cutover 11 Des 2026 (POST curl kembali
// 200 tanpa Access-Control-Allow-Origin). Allowlist ketat, tanpa refleksi
// origin sembarang; tanpa credentials (token sesi dikirim di body).
const CORS_ORIGINS = new Set([
  "https://dfhstores-design.github.io",
  "https://nara-nusa.vercel.app",
  "https://naranusa-eight.vercel.app",
]);

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  if (!CORS_ORIGINS.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

export async function OPTIONS(req: Request): Promise<Response> {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

export async function POST(req: Request): Promise<Response> {
  const cors = corsHeaders(req);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(err('BAD_REQUEST', 'Badan permintaan bukan JSON yang valid.'), { headers: cors });
  }
  const action = typeof body?.action === 'string' ? body.action : '';
  // IP pemanggil untuk rate limit server (Slice 2A): entri pertama
  // x-forwarded-for bila ada, fallback '-'. Handler membaca body._ip.
  const forwarded = req.headers.get('x-forwarded-for') ?? '';
  body._ip = forwarded.split(',')[0]?.trim() || '-';
  const handler = handlers[action as Action];
  if (!handler) {
    return NextResponse.json(err('BAD_REQUEST', 'action tidak dikenal.'), { headers: cors });
  }
  try {
    const hasil = await handler(body);
    return NextResponse.json(hasil, { headers: cors });
  } catch (e) {
    console.error('api/exec', action, e instanceof Error ? e.message : String(e));
    return NextResponse.json(err('INTERNAL', 'Terjadi kesalahan di server. Coba lagi.'), { headers: cors });
  }
}
