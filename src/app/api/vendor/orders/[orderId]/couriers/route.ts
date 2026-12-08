import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Vendor from '@/models/Vendor';
import { extractVendorToken, verifyVendorToken } from '@/lib/vendor-jwt';
import {
  getDefaultWarehouse,
  gramsToKg,
  quoteShipping,
  type DeliveryCostLike,
  type ShipmentRowLike,
} from '@/lib/shipping';

export async function GET(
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
    await connectDB();

    const vendor = await Vendor.findOne({ email: decoded.email });
    if (!vendor) {
      return NextResponse.json({ message: 'Vendor not found' }, { status: 404 });
    }

    const order = await Order.findOne({ orderId }).populate(
      'items.productId',
      'name weight shippingInfo'
    );

    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    const vendorItems = order.items.filter(
      (item: { vendorId: string }) => String(item.vendorId) === String(vendor._id)
    );

    if (vendorItems.length === 0) {
      return NextResponse.json(
        { message: 'No items found for this vendor in this order' },
        { status: 404 }
      );
    }

    const vendorShipment =
      order.deliveryDetails.shipments?.find(
        (s: ShipmentRowLike) => String(s.vendorId) === String(vendor._id)
      ) ||
      order.deliveryDetails.vendorShipments?.find(
        (s: ShipmentRowLike) => String(s.vendorId) === String(vendor._id)
      );

    if (!vendorShipment) {
      return NextResponse.json(
        { message: 'Shipment not created yet for this vendor' },
        { status: 400 }
      );
    }

    const checkoutCost = order.deliveryDetails.deliveryCosts?.find(
      (c: DeliveryCostLike) => String(c.vendorId) === String(vendor._id)
    );

    const warehouse = getDefaultWarehouse(vendor);
    const vendorTotal = vendorItems.reduce(
      (sum: number, item: { finalPrice: number; quantity: number }) =>
        sum + item.finalPrice * item.quantity,
      0
    );
    const vendorWeight = vendorItems.reduce(
      (
        sum: number,
        item: { productId?: { shippingInfo?: { weight?: number } }; quantity: number }
      ) => sum + gramsToKg(item.productId?.shippingInfo?.weight, item.quantity),
      0
    );

    const quotes = await quoteShipping({
      pickupPostcode: warehouse?.postalCode || vendor.pickupAddress?.postalCode || '110001',
      deliveryPostcode: order.shippingAddress.pincode,
      weightKg: Math.max(vendorWeight, 0.1),
      cod: order.paymentDetails.method === 'cod',
      declaredValue: vendorTotal,
    });

    const couriers = quotes.map((q) => ({
      provider: q.provider,
      courierId: q.courierId,
      courierName: q.courierName,
      rate: q.rate,
      estimatedDays: q.estimatedDays,
      rating: q.meta?.rating,
      deliveryPerformance: q.meta?.deliveryPerformance,
      isRecommended:
        q.isRecommended ||
        (checkoutCost && String(checkoutCost.courierId) === String(q.courierId)),
      checkoutSelected: checkoutCost && String(checkoutCost.courierId) === String(q.courierId),
    }));

    return NextResponse.json({
      success: true,
      couriers,
      checkoutCourierId: checkoutCost?.courierId,
      checkoutProvider: checkoutCost?.provider,
      recommendedCourierId: couriers.find((c) => c.isRecommended)?.courierId,
    });
  } catch (error) {
    console.error('Get couriers error:', error);
    return NextResponse.json(
      {
        message: 'Failed to get available couriers',
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
