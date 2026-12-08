import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import Order from '@/models/Order';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { canManagePayments } from '@/lib/admin-rbac';
import { csvResponse, toCsv } from '@/lib/csv';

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

    if (!canManagePayments(payload)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: manage_payments permission required' },
        { status: 403 }
      );
    }

    await connectDB();
    const admin = await Admin.findById(payload.adminId);
    if (!admin || !admin.isActive) {
      return NextResponse.json({ success: false, message: 'Admin not found' }, { status: 404 });
    }

    const { searchParams } = new URL(request.url);
    const paymentStatus = searchParams.get('paymentStatus');
    const method = searchParams.get('method');
    const limit = Math.min(parseInt(searchParams.get('limit') || '5000', 10), 10000);

    const filter: Record<string, unknown> = {};
    if (paymentStatus && paymentStatus !== 'all') {
      filter['paymentDetails.status'] = paymentStatus;
    }
    if (method === 'cod' || method === 'online') {
      filter['paymentDetails.method'] = method;
    }

    const orders = await Order.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('userId', 'name email')
      .select('orderId status paymentDetails orderSummary userId shippingAddress createdAt updatedAt')
      .lean();

    const csv = toCsv(
      [
        'orderId',
        'orderStatus',
        'paymentMethod',
        'paymentStatus',
        'totalAmount',
        'transactionId',
        'customerName',
        'customerEmail',
        'createdAt',
        'updatedAt',
      ],
      orders.map((order) => {
        const user =
          order.userId && typeof order.userId === 'object'
            ? (order.userId as { name?: string; email?: string })
            : undefined;
        return [
          order.orderId,
          order.status,
          order.paymentDetails?.method || '',
          order.paymentDetails?.status || '',
          order.orderSummary?.totalAmount ?? '',
          order.paymentDetails?.transactionId ||
            order.paymentDetails?.cashfreePaymentId ||
            '',
          order.shippingAddress?.fullName || user?.name || '',
          user?.email || '',
          order.createdAt ? new Date(order.createdAt).toISOString() : '',
          order.updatedAt ? new Date(order.updatedAt).toISOString() : '',
        ];
      })
    );

    return csvResponse(csv, `payments-${new Date().toISOString().slice(0, 10)}.csv`);
  } catch (error) {
    console.error('Admin payments export error:', error);
    return NextResponse.json({ success: false, message: 'Failed to export payments' }, { status: 500 });
  }
}
