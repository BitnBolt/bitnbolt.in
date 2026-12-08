import { connectDB } from '@/lib/db';
import { mapShiprocketStatus } from '@/lib/shipping';
import { applyShipmentStatusUpdate } from '@/lib/shipping/sync-shipment';
import { NextRequest, NextResponse } from 'next/server';

/**
 * Shared Shiprocket tracking webhook handler.
 * Prefer the panel URL: POST /api/shipping/webhooks/carrier-tracking
 * (Shiprocket rejects URLs containing "shiprocket" / "sr" / "kr".)
 */
export async function handleShiprocketWebhook(req: NextRequest) {
  try {
    const secret = process.env.SHIPROCKET_WEBHOOK_SECRET;
    if (secret) {
      const header = req.headers.get('x-api-key') || req.headers.get('authorization');
      const urlToken = new URL(req.url).searchParams.get('token');
      const ok =
        header === secret ||
        header === `Bearer ${secret}` ||
        urlToken === secret;
      if (!ok) {
        return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
      }
    }

    const body = await req.json();
    await connectDB();

    const awb =
      body.awb ||
      body.awb_code ||
      body.AWB ||
      body?.current_status?.awb_code ||
      body?.shipment?.awb;
    const srOrderId = body.order_id || body.sr_order_id || body?.current_status?.order_id;
    const statusRaw =
      body.current_status ||
      body.shipment_status ||
      body.status ||
      body?.current_status?.current_status ||
      '';

    const result = await applyShipmentStatusUpdate({
      awb: awb ? String(awb) : undefined,
      providerOrderId: srOrderId ? String(srOrderId) : undefined,
      status: mapShiprocketStatus(String(statusRaw)),
      activity: String(body.current_status || body.status || statusRaw || 'Carrier update'),
      location: body.current_timestamp_location || body.location,
      time: body.current_timestamp ? new Date(body.current_timestamp) : new Date(),
      raw: body,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error('Shiprocket webhook error:', error);
    return NextResponse.json({ success: false, message: 'Webhook processing failed' }, { status: 500 });
  }
}
