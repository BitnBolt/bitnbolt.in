import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Admin from '@/models/Admin';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageOrders } from '@/lib/admin-rbac';

function csvEscape(value: unknown): string {
  const raw = value == null ? '' : String(value);
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export async function GET(request: NextRequest) {
  try {
    const token = extractTokenFromHeader(request.headers.get('authorization'));
    if (!token) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const payload = verifyAdminToken(token);
    if (!payload) {
      return NextResponse.json({ success: false, message: 'Invalid or expired token' }, { status: 401 });
    }

    if (!canManageOrders(payload)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: manage_orders permission required' },
        { status: 403 }
      );
    }

    await connectDB();
    const admin = await Admin.findById(payload.adminId);
    if (!admin || !admin.isActive) {
      return NextResponse.json({ success: false, message: 'Admin not found' }, { status: 404 });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const vendorId = searchParams.get('vendorId');
    const paymentStatus = searchParams.get('paymentStatus');
    const query = searchParams.get('query');
    const limit = Math.min(parseInt(searchParams.get('limit') || '2000', 10), 5000);

    const searchFilters: Record<string, unknown> = {};
    if (status) searchFilters.status = status;
    if (paymentStatus) searchFilters['paymentDetails.status'] = paymentStatus;
    if (vendorId && mongoose.Types.ObjectId.isValid(vendorId)) {
      searchFilters['items.vendorId'] = new mongoose.Types.ObjectId(vendorId);
    }
    if (query) {
      searchFilters.$or = [
        { orderId: { $regex: query, $options: 'i' } },
        { 'shippingAddress.fullName': { $regex: query, $options: 'i' } },
        { 'billingAddress.fullName': { $regex: query, $options: 'i' } },
      ];
    }

    const orders = await Order.find(searchFilters)
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('userId', 'name email')
      .lean();

    const header = [
      'orderId',
      'status',
      'paymentMethod',
      'paymentStatus',
      'totalAmount',
      'customerName',
      'customerEmail',
      'shippingCity',
      'shippingState',
      'itemCount',
      'createdAt',
    ];

    const rows = orders.map((order) => {
      const user =
        order.userId && typeof order.userId === 'object'
          ? (order.userId as { name?: string; email?: string })
          : undefined;
      return [
        order.orderId,
        order.status,
        order.paymentDetails?.method,
        order.paymentDetails?.status,
        order.orderSummary?.totalAmount,
        order.shippingAddress?.fullName || user?.name || '',
        user?.email || '',
        order.shippingAddress?.city || '',
        order.shippingAddress?.state || '',
        order.items?.length ?? 0,
        order.createdAt ? new Date(order.createdAt).toISOString() : '',
      ]
        .map(csvEscape)
        .join(',');
    });

    const csv = [header.join(','), ...rows].join('\n');
    const filename = `orders-${new Date().toISOString().slice(0, 10)}.csv`;

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    console.error('Admin orders export error:', error);
    return NextResponse.json({ success: false, message: 'Failed to export orders' }, { status: 500 });
  }
}
