import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import { trackByProvider, type ShippingProvider, type ShipmentRowLike } from '@/lib/shipping';

export async function GET(req: Request) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    const { searchParams } = new URL(req.url);
    const orderId = searchParams.get('orderId');
    const awbCode = searchParams.get('awbCode');

    if (!orderId && !awbCode) {
      return NextResponse.json(
        { message: 'Order ID or AWB code is required' },
        { status: 400 }
      );
    }

    await connectDB();

    let order;
    if (orderId) {
      order = await Order.findOne({ orderId });
    } else if (awbCode) {
      order = await Order.findOne({
        $or: [
          { 'deliveryDetails.awbCode': awbCode },
          { 'deliveryDetails.shipments.awb': awbCode },
          { 'deliveryDetails.vendorShipments.awbCode': awbCode },
        ],
      });
    }

    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    // Owner check for orderId; AWB track is public for known AWBs
    if (orderId) {
      if (!session?.user?.id || String(order.userId) !== session.user.id) {
        return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
      }
    }

    const shipment =
      (awbCode &&
        (order.deliveryDetails.shipments?.find((s: ShipmentRowLike) => s.awb === awbCode) ||
          order.deliveryDetails.vendorShipments?.find(
            (s: ShipmentRowLike) => s.awbCode === awbCode
          ))) ||
      order.deliveryDetails.shipments?.[0] ||
      order.deliveryDetails.vendorShipments?.[0];

    const awb =
      awbCode ||
      (shipment as { awb?: string; awbCode?: string } | undefined)?.awb ||
      (shipment as { awbCode?: string } | undefined)?.awbCode ||
      order.deliveryDetails.awbCode;

    if (!awb) {
      return NextResponse.json({ message: 'AWB not generated yet' }, { status: 400 });
    }

    const provider = ((shipment as { provider?: ShippingProvider } | undefined)?.provider ||
      (String(order.deliveryDetails.provider || 'shiprocket').toLowerCase().includes('delhivery')
        ? 'delhivery'
        : 'shiprocket')) as ShippingProvider;

    const tracking = await trackByProvider(provider, awb);

    return NextResponse.json({
      success: true,
      provider,
      tracking: {
        status: tracking.status,
        tracking_details: tracking.activities.map((a) => ({
          status: a.status,
          time: a.time,
          location: a.location,
          activity: a.activity,
        })),
        raw: tracking.raw,
      },
      orderId: order.orderId,
      awbCode: awb,
      courierName:
        (shipment as { courierName?: string } | undefined)?.courierName ||
        order.deliveryDetails.courierName,
      currentStatus: tracking.status,
      trackUrl:
        provider === 'delhivery'
          ? `https://www.delhivery.com/track/package/${awb}`
          : `https://shiprocket.co/tracking/${awb}`,
    });
  } catch (error) {
    console.error('Tracking error:', error);
    return NextResponse.json({ message: 'Failed to get tracking details' }, { status: 500 });
  }
}
