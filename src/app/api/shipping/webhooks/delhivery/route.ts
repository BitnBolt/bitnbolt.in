import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { mapDelhiveryStatus } from '@/lib/shipping';
import { applyShipmentStatusUpdate } from '@/lib/shipping/sync-shipment';

/**
 * Configure in Delhivery:
 * POST /api/shipping/webhooks/delhivery
 * Optional: DELHIVERY_WEBHOOK_SECRET via x-api-key or ?token=
 */
export async function POST(req: NextRequest) {
  try {
    const secret = process.env.DELHIVERY_WEBHOOK_SECRET;
    if (secret) {
      const header = req.headers.get('x-api-key') || req.headers.get('authorization');
      const urlToken = new URL(req.url).searchParams.get('token');
      const ok =
        header === secret ||
        header === `Token ${secret}` ||
        header === `Bearer ${secret}` ||
        urlToken === secret;
      if (!ok) {
        return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
      }
    }

    const body = await req.json();
    await connectDB();

    const shipment = body.Shipment || body.shipment || body;
    const awb = shipment.AWB || shipment.waybill || body.waybill || body.AWB;
    const statusRaw =
      shipment.Status?.Status ||
      shipment.status ||
      body.Status ||
      body.status ||
      '';

    const result = await applyShipmentStatusUpdate({
      awb: awb ? String(awb) : undefined,
      status: mapDelhiveryStatus(String(statusRaw)),
      activity: String(
        shipment.Status?.StatusLocation ||
          shipment.Instructions ||
          statusRaw ||
          'Delhivery update'
      ),
      location: shipment.Status?.StatusLocation || body.location,
      time: shipment.Status?.StatusDateTime
        ? new Date(shipment.Status.StatusDateTime)
        : new Date(),
      raw: body,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error('Delhivery webhook error:', error);
    return NextResponse.json({ success: false, message: 'Webhook processing failed' }, { status: 500 });
  }
}
