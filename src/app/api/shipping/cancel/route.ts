import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Vendor from '@/models/Vendor';
import Admin from '@/models/Admin';
import { extractVendorToken, verifyVendorToken } from '@/lib/vendor-jwt';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageOrders } from '@/lib/admin-rbac';
import { cancelByProvider, type ShippingProvider, type ShipmentRowLike } from '@/lib/shipping';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { orderId, awb, vendorId: bodyVendorId } = body as {
      orderId?: string;
      awb?: string;
      vendorId?: string;
    };

    if (!orderId && !awb) {
      return NextResponse.json({ message: 'orderId or awb required' }, { status: 400 });
    }

    await connectDB();

    let actor: 'admin' | 'vendor' | null = null;
    let vendorMongoId: string | null = null;

    const adminToken = extractAdminToken(req);
    if (adminToken) {
      const payload = verifyAdminToken(adminToken);
      if (payload && canManageOrders(payload)) {
        const admin = await Admin.findById(payload.adminId);
        if (admin?.isActive) actor = 'admin';
      }
    }

    if (!actor) {
      const vendorToken = extractVendorToken(req);
      if (vendorToken) {
        const payload = verifyVendorToken(vendorToken);
        if (payload) {
          const vendor = await Vendor.findById(payload.vendorId);
          if (vendor) {
            actor = 'vendor';
            vendorMongoId = String(vendor._id);
          }
        }
      }
    }

    if (!actor) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const order = orderId
      ? await Order.findOne({ orderId })
      : await Order.findOne({
          $or: [
            { 'deliveryDetails.awbCode': awb },
            { 'deliveryDetails.shipments.awb': awb },
            { 'deliveryDetails.vendorShipments.awbCode': awb },
          ],
        });

    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    const targetVendorId = bodyVendorId || vendorMongoId;
    const shipment =
      order.deliveryDetails.shipments?.find((s: ShipmentRowLike) => {
        if (awb && s.awb === awb) return true;
        if (targetVendorId && String(s.vendorId) === String(targetVendorId)) return true;
        return false;
      }) ||
      order.deliveryDetails.vendorShipments?.find((s: ShipmentRowLike) => {
        if (awb && s.awbCode === awb) return true;
        if (targetVendorId && String(s.vendorId) === String(targetVendorId)) return true;
        return false;
      });

    if (!shipment) {
      return NextResponse.json({ message: 'Shipment not found' }, { status: 404 });
    }

    if (actor === 'vendor' && String((shipment as { vendorId: string }).vendorId) !== vendorMongoId) {
      return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
    }

    const provider = ((shipment as { provider?: ShippingProvider }).provider ||
      'shiprocket') as ShippingProvider;
    const providerOrderId =
      (shipment as { providerOrderId?: string; shiprocketOrderId?: string }).providerOrderId ||
      (shipment as { shiprocketOrderId?: string }).shiprocketOrderId;
    const shipmentAwb =
      (shipment as { awb?: string; awbCode?: string }).awb ||
      (shipment as { awbCode?: string }).awbCode;

    await cancelByProvider(provider, {
      providerOrderId,
      awb: shipmentAwb,
    });

    if ('status' in shipment) {
      (shipment as { status: string }).status = 'cancelled';
      (shipment as { updatedAt?: Date }).updatedAt = new Date();
    }
    if ('shiprocketStatus' in shipment) {
      (shipment as { shiprocketStatus?: string }).shiprocketStatus = 'failed';
    }

    order.statusHistory.push({
      status: order.status,
      comment: `Shipment cancelled via ${provider} by ${actor}`,
      updatedBy: actor,
      timestamp: new Date(),
    });

    await order.save();

    return NextResponse.json({ success: true, message: 'Shipment cancelled' });
  } catch (error) {
    console.error('Cancel shipment error:', error);
    return NextResponse.json(
      {
        message: 'Failed to cancel shipment',
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
