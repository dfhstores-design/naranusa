import { NextResponse } from 'next/server';
import {
  verifikasiSignatureLynk,
  simpanPembayaranLynk,
} from '@/lib/server/handlers/langganan';

export const runtime = 'nodejs';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function POST(request: Request) {
  try {
    let payload: unknown;

    try {
      payload = await request.json();
    } catch {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    const payloadRecord = isRecord(payload) ? payload : undefined;
    const event = payloadRecord?.event;

    if (event === 'test_event') {
      return NextResponse.json({ ok: true });
    }

    if (event === 'payment.expired') {
      return NextResponse.json({ ok: true });
    }

    if (event !== 'payment.received') {
      return NextResponse.json({ ok: true });
    }

    const merchantKey = process.env.LYNK_MERCHANT_KEY?.trim();
    if (!merchantKey) {
      return NextResponse.json({ ok: false }, { status: 503 });
    }

    const signature = request.headers.get('x-lynk-signature') ?? '';
    const data = payloadRecord && isRecord(payloadRecord.data) ? payloadRecord.data : undefined;
    const messageData = data && isRecord(data.message_data) ? data.message_data : undefined;

    const totals = messageData && isRecord(messageData.totals) ? messageData.totals : undefined;

    const grandTotal = totals?.grandTotal as Parameters<typeof verifikasiSignatureLynk>[0];
    const refId = messageData?.refId as Parameters<typeof verifikasiSignatureLynk>[1];
    const messageId = data?.message_id as Parameters<typeof verifikasiSignatureLynk>[2];

    const valid = verifikasiSignatureLynk(
      grandTotal,
      refId,
      messageId,
      signature,
      merchantKey
    );

    if (!valid) {
      return NextResponse.json({ ok: false }, { status: 401 });
    }

    await simpanPembayaranLynk(payload as Parameters<typeof simpanPembayaranLynk>[0]);

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
