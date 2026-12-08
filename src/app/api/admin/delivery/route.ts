import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Admin from '@/models/Admin';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageOrders } from '@/lib/admin-rbac';
import { isDelhiveryConfigured, isShiprocketConfigured, trackByProvider } from '@/lib/shipping';

async function requireOrdersAdmin(request: NextRequest) {
  const token = extractAdminToken(request);
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const payload = verifyAdminToken(token);
  if (!payload || !canManageOrders(payload)) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Forbidden: manage_orders required' },
        { status: 403 }
      ),
    };
  }
  await connectDB();
  const admin = await Admin.findById(payload.adminId);
  if (!admin?.isActive) {
    return { error: NextResponse.json({ success: false, message: 'Admin not found' }, { status: 404 }) };
  }
  return { admin, payload };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireOrdersAdmin(request);
    if ('error' in auth && auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const provider = searchParams.get('provider');
    const awb = searchParams.get('awb');
    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const limit = Math.min(50, Math.max(1, Number(searchParams.get('limit') || 20)));

    const match: Record<string, unknown> = {
      $or: [
        { 'deliveryDetails.shipments.0': { $exists: true } },
        { 'deliveryDetails.vendorShipments.0': { $exists: true } },
        { 'deliveryDetails.awbCode': { $exists: true, $ne: null } },
      ],
    };

    if (awb) {
      match.$or = [
        { 'deliveryDetails.awbCode': awb },
        { 'deliveryDetails.shipments.awb': awb },
        { 'deliveryDetails.vendorShipments.awbCode': awb },
      ];
    }

    const orders = await Order.find(match)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select(
        'orderId status deliveryDetails shippingAddress createdAt updatedAt items.vendorId'
      )
      .lean();

    const shipments = [];
    for (const order of orders) {
      const list =
        (order.deliveryDetails?.shipments && order.deliveryDetails.shipments.length > 0
          ? order.deliveryDetails.shipments
          : order.deliveryDetails?.vendorShipments) || [];

      for (const s of list) {
        const row = {
          orderId: order.orderId,
          orderStatus: order.status,
          vendorId: s.vendorId,
          provider: s.provider || order.deliveryDetails?.provider || 'shiprocket',
          awb: ('awb' in s ? s.awb : undefined) || ('awbCode' in s ? s.awbCode : undefined),
          courierName: s.courierName,
          status: s.status || ('shiprocketStatus' in s ? s.shiprocketStatus : 'pending'),
          warehouseId: 'warehouseId' in s ? s.warehouseId : undefined,
          updatedAt: s.updatedAt,
          createdAt: s.createdAt,
        };

        if (status && String(row.status) !== status) continue;
        if (provider && String(row.provider).toLowerCase() !== provider.toLowerCase()) continue;
        shipments.push(row);
      }

      if (list.length === 0 && order.deliveryDetails?.awbCode) {
        const row = {
          orderId: order.orderId,
          orderStatus: order.status,
          vendorId: null,
          provider: order.deliveryDetails.provider || 'shiprocket',
          awb: order.deliveryDetails.awbCode,
          courierName: order.deliveryDetails.courierName,
          status: order.deliveryDetails.shiprocketStatus || 'pending',
          warehouseId: undefined,
          updatedAt: order.updatedAt,
          createdAt: order.createdAt,
        };
        if (status && String(row.status) !== status) continue;
        if (provider && String(row.provider).toLowerCase() !== provider.toLowerCase()) continue;
        shipments.push(row);
      }
    }

    return NextResponse.json({
      success: true,
      page,
      limit,
      count: shipments.length,
      shipments,
      carriers: {
        shiprocketConfigured: isShiprocketConfigured(),
        delhiveryConfigured: isDelhiveryConfigured(),
        shiprocketWebhook: '/api/shipping/webhooks/carrier-tracking',
        delhiveryWebhook: '/api/shipping/webhooks/delhivery',
      },
    });
  } catch (error) {
    console.error('Admin delivery list error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load deliveries' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireOrdersAdmin(request);
    if ('error' in auth && auth.error) return auth.error;

    const body = await request.json();
    const { action, orderId, awb, provider } = body as {
      action?: string;
      orderId?: string;
      awb?: string;
      provider?: 'shiprocket' | 'delhivery';
    };

    if (action === 'refresh' && awb) {
      const tracking = await trackByProvider(provider || 'shiprocket', awb);
      return NextResponse.json({ success: true, tracking });
    }

    if (action === 'health') {
      return NextResponse.json({
        success: true,
        carriers: {
          shiprocketConfigured: isShiprocketConfigured(),
          delhiveryConfigured: isDelhiveryConfigured(),
          shiprocketWebhook: '/api/shipping/webhooks/carrier-tracking',
          delhiveryWebhook: '/api/shipping/webhooks/delhivery',
        },
      });
    }

    return NextResponse.json(
      { success: false, message: 'Unknown action', orderId },
      { status: 400 }
    );
  } catch (error) {
    console.error('Admin delivery action error:', error);
    return NextResponse.json({ success: false, message: 'Action failed' }, { status: 500 });
  }
}
