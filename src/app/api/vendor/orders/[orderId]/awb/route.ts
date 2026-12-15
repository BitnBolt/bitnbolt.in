import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Vendor from '@/models/Vendor';
import { generateShiprocketAWB } from '@/lib/shiprocket';
import { extractVendorToken, verifyVendorToken } from '@/lib/vendor-jwt';
import type { DeliveryCostLike, ShipmentRowLike } from '@/lib/shipping';
import User from '@/models/User';
import { mailAsync, emailCustomerShipmentUpdate } from '@/lib/transactional-email';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const token = extractVendorToken(req);
    if (!token) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const decoded = verifyVendorToken(token);
    if (!decoded) {
      return NextResponse.json({ message: 'Invalid token' }, { status: 401 });
    }

    const { orderId } = await params;
    const body = await req.json().catch(() => ({}));
    let { courierId } = body as { courierId?: string | number };

    await connectDB();

    const vendor = await Vendor.findOne({ email: decoded.email });
    if (!vendor) {
      return NextResponse.json({ message: 'Vendor not found' }, { status: 404 });
    }

    const order = await Order.findOne({ orderId });
    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    const hasVendorItems = order.items.some(
      (item: { vendorId: string }) => String(item.vendorId) === String(vendor._id)
    );
    if (!hasVendorItems) {
      return NextResponse.json(
        { message: 'No items found for this vendor in this order' },
        { status: 404 }
      );
    }

    const shipment =
      order.deliveryDetails.shipments?.find(
        (s: ShipmentRowLike) => String(s.vendorId) === String(vendor._id)
      ) || null;
    const vendorShipment = order.deliveryDetails.vendorShipments?.find(
      (s: ShipmentRowLike) => String(s.vendorId) === String(vendor._id)
    );

    if (!vendorShipment && !shipment) {
      return NextResponse.json(
        { message: 'Shipment not created yet for this vendor' },
        { status: 400 }
      );
    }

    const provider = shipment?.provider || vendorShipment?.provider || 'shiprocket';
    if (provider === 'delhivery') {
      return NextResponse.json({
        success: true,
        message: 'Delhivery waybill already assigned at create time',
        awbCode: shipment?.awb || vendorShipment?.awbCode,
        courierName: 'Delhivery',
        trackUrl: shipment?.awb
          ? `https://www.delhivery.com/track/package/${shipment.awb}`
          : undefined,
      });
    }

    if (vendorShipment?.awbCode || shipment?.awb) {
      return NextResponse.json(
        { message: 'AWB already generated for this vendor' },
        { status: 400 }
      );
    }

    // Prefer checkout-bound courier when vendor does not override
    if (!courierId) {
      const cost = order.deliveryDetails.deliveryCosts?.find(
        (c: DeliveryCostLike) => String(c.vendorId) === String(vendor._id)
      );
      courierId = cost?.courierId || vendorShipment?.courierCompanyId || shipment?.courierId;
    }

    if (!courierId) {
      return NextResponse.json({ message: 'Courier ID is required' }, { status: 400 });
    }

    const providerShipmentId =
      shipment?.providerShipmentId || vendorShipment?.shiprocketShipmentId;
    if (!providerShipmentId) {
      return NextResponse.json({ message: 'Missing provider shipment id' }, { status: 400 });
    }

    const awbResult = await generateShiprocketAWB(providerShipmentId, courierId.toString());

    const awb = awbResult.response.data.awb_code;
    const courierName = awbResult.response.data.courier_name;
    const courierCompanyId = awbResult.response.data.courier_company_id.toString();

    if (vendorShipment) {
      vendorShipment.awbCode = awb;
      vendorShipment.courierName = courierName;
      vendorShipment.courierCompanyId = courierCompanyId;
      vendorShipment.shiprocketStatus = 'shipped';
      vendorShipment.status = 'in_transit';
      vendorShipment.updatedAt = new Date();
    }

    if (shipment) {
      shipment.awb = awb;
      shipment.courierName = courierName;
      shipment.courierId = courierCompanyId;
      shipment.status = 'in_transit';
      shipment.updatedAt = new Date();
    } else {
      if (!order.deliveryDetails.shipments) order.deliveryDetails.shipments = [];
      order.deliveryDetails.shipments.push({
        vendorId: vendor._id,
        warehouseId: vendorShipment?.warehouseId,
        provider: 'shiprocket',
        providerOrderId: vendorShipment?.shiprocketOrderId,
        providerShipmentId,
        awb,
        courierName,
        courierId: courierCompanyId,
        status: 'in_transit',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    if (!order.deliveryDetails.awbCode) {
      order.deliveryDetails.awbCode = awb;
      order.deliveryDetails.courierName = courierName;
      order.deliveryDetails.courierCompanyId = courierCompanyId;
      order.deliveryDetails.shiprocketStatus = 'shipped';
      order.deliveryDetails.trackingId = awb;
    }

    order.status = 'shipped';
    order.statusHistory.push({
      status: 'shipped',
      comment: `AWB generated and order shipped via ${courierName}`,
      updatedBy: vendor.shopName || vendor.seller_name,
      timestamp: new Date(),
    });

    await order.save();

    const trackUrl = `https://shiprocket.co/tracking/${awb}`;
    mailAsync(async () => {
      const user = await User.findById(order.userId).select('email name');
      if (!user?.email) return;
      await emailCustomerShipmentUpdate({
        to: user.email,
        name: user.name || order.shippingAddress?.fullName,
        orderId: order.orderId,
        status: 'in_transit',
        awb,
        courierName,
        trackUrl,
      });
    });

    return NextResponse.json({
      success: true,
      message: 'AWB generated successfully',
      awbCode: awb,
      courierName,
      courierCompanyId,
      pickupScheduledDate: awbResult.response.data.pickup_scheduled_date,
      trackUrl,
    });
  } catch (error) {
    console.error('Generate AWB error:', error);
    return NextResponse.json(
      {
        message: 'Failed to generate AWB',
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
