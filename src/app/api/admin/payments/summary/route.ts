import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import Admin from '@/models/Admin';
import { canManagePayments } from '@/lib/admin-rbac';

export async function GET(request: NextRequest) {
  try {
    const token = extractAdminToken(request);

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

    const { expireUnpaidOnlineOrders } = await import('@/lib/expire-unpaid-orders');
    await expireUnpaidOnlineOrders().catch((err) =>
      console.error('expireUnpaidOnlineOrders failed:', err)
    );

    const orders = await Order.find({ status: { $ne: 'cancelled' } })
      .sort({ createdAt: -1 })
      .limit(50)
      .select('orderId status paymentDetails orderSummary userId createdAt updatedAt')
      .lean();

    const summary = orders.reduce(
      (acc, order) => {
        const amount = order.orderSummary?.totalAmount || 0;
        // Don't inflate "revenue" with unpaid/failed rows — track paid separately
        if (order.paymentDetails?.status === 'paid') {
          acc.totalRevenue += amount;
          acc.successful += amount;
        } else if (order.paymentDetails?.status === 'pending') {
          acc.pending += amount;
        } else if (order.paymentDetails?.status === 'failed') {
          acc.failed += amount;
        } else if (order.paymentDetails?.status === 'refunded') {
          acc.refunded += amount;
        }

        if (order.paymentDetails?.method === 'cod') {
          acc.cod += amount;
        } else if (order.paymentDetails?.status === 'paid') {
          acc.prepaid += amount;
        }

        return acc;
      },
      { totalRevenue: 0, successful: 0, pending: 0, failed: 0, refunded: 0, cod: 0, prepaid: 0 }
    );

    return NextResponse.json({
      success: true,
      summary,
      latestPayments: orders,
    });
  } catch (error) {
    console.error('Admin payments summary error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to load payment summary' },
      { status: 500 }
    );
  }
}


