import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import { trackByProvider, type ShippingProvider, type ShipmentRowLike } from '@/lib/shipping';
import { applyShipmentStatusUpdate } from '@/lib/shipping/sync-shipment';

/**
 * Fallback poller for stuck in-transit shipments when webhooks miss.
 * Secure with CRON_SECRET header Authorization: Bearer <secret>
 */
export async function GET(req: NextRequest) {
  try {
    const secret = process.env.CRON_SECRET;
    if (secret) {
      const auth = req.headers.get('authorization');
      if (auth !== `Bearer ${secret}`) {
        return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
      }
    }

    await connectDB();

    const orders = await Order.find({
      status: { $in: ['processing', 'shipped'] },
      $or: [
        { 'deliveryDetails.shipments.awb': { $exists: true, $ne: null } },
        { 'deliveryDetails.vendorShipments.awbCode': { $exists: true, $ne: null } },
        { 'deliveryDetails.awbCode': { $exists: true, $ne: null } },
      ],
    })
      .sort({ updatedAt: 1 })
      .limit(40)
      .select('orderId deliveryDetails status');

    const results: Array<Record<string, unknown>> = [];

    for (const order of orders) {
      const shipments =
        order.deliveryDetails.shipments && order.deliveryDetails.shipments.length > 0
          ? order.deliveryDetails.shipments.map((s: ShipmentRowLike) => ({
              awb: s.awb,
              provider: (s.provider || 'shiprocket') as ShippingProvider,
              status: s.status,
            }))
          : (order.deliveryDetails.vendorShipments || []).map((s: ShipmentRowLike) => ({
              awb: s.awbCode,
              provider: (s.provider || 'shiprocket') as ShippingProvider,
              status: s.status || s.shiprocketStatus,
            }));

      for (const s of shipments) {
        if (!s.awb) continue;
        if (s.status === 'delivered' || s.status === 'cancelled' || s.status === 'rto') continue;

        try {
          const tracking = await trackByProvider(s.provider, s.awb);
          const updated = await applyShipmentStatusUpdate({
            awb: s.awb,
            status: tracking.status,
            activity: tracking.activities[0]?.activity || tracking.status,
            location: tracking.activities[0]?.location,
            raw: tracking.raw,
          });
          results.push({ orderId: order.orderId, awb: s.awb, ...updated });
        } catch (error) {
          results.push({
            orderId: order.orderId,
            awb: s.awb,
            error: error instanceof Error ? error.message : 'track failed',
          });
        }
      }
    }

    return NextResponse.json({ success: true, polled: results.length, results });
  } catch (error) {
    console.error('Shipping poll cron error:', error);
    return NextResponse.json({ success: false, message: 'Poll failed' }, { status: 500 });
  }
}
