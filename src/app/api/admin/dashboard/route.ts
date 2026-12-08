import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import Order from '@/models/Order';
import Product from '@/models/Products';
import SupportTicket from '@/models/SupportTicket';
import User from '@/models/User';
import Vendor from '@/models/Vendor';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';

async function requireAdmin(request: NextRequest) {
  const token = extractAdminToken(request);
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const payload = verifyAdminToken(token);
  if (!payload) {
    return { error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }) };
  }
  await connectDB();
  const admin = await Admin.findById(payload.adminId).select('_id admin_name email role isActive');
  if (!admin || !admin.isActive) {
    return { error: NextResponse.json({ success: false, message: 'Admin not found' }, { status: 404 }) };
  }
  return { admin };
}

function startOfDaysAgo(days: number) {
  const d = new Date();
  d.setDate(d.getDate() - (days - 1));
  d.setHours(0, 0, 0, 0);
  return d;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request);
    if ('error' in auth && auth.error) return auth.error;

    const { expireUnpaidOnlineOrders } = await import('@/lib/expire-unpaid-orders');
    await expireUnpaidOnlineOrders().catch((err) =>
      console.error('expireUnpaidOnlineOrders failed:', err)
    );

    const rangeStart = startOfDaysAgo(30);
    const now = new Date();
    const notCancelled = { status: { $ne: 'cancelled' } };

    const [
      totalUsers,
      totalProducts,
      vendorCounts,
      lifetimeOrders,
      periodOrderStats,
      paidPeriodRevenue,
      statusCounts,
      pendingCancellations,
      pendingReturns,
      openTickets,
      recentOrders,
    ] = await Promise.all([
      User.countDocuments(),
      Product.countDocuments(),
      Vendor.aggregate([
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            approved: {
              $sum: {
                $cond: [{ $and: [{ $eq: ['$approved', true] }, { $ne: ['$suspended', true] }] }, 1, 0],
              },
            },
            pending: {
              $sum: {
                $cond: [{ $and: [{ $eq: ['$approved', false] }, { $ne: ['$suspended', true] }] }, 1, 0],
              },
            },
            suspended: {
              $sum: { $cond: [{ $eq: ['$suspended', true] }, 1, 0] },
            },
          },
        },
      ]),
      Order.countDocuments(notCancelled),
      Order.aggregate([
        {
          $match: {
            createdAt: { $gte: rangeStart, $lte: now },
            status: { $ne: 'cancelled' },
          },
        },
        {
          $group: {
            _id: null,
            orders: { $sum: 1 },
            gmv: { $sum: '$orderSummary.totalAmount' },
          },
        },
      ]),
      Order.aggregate([
        {
          $match: {
            createdAt: { $gte: rangeStart, $lte: now },
            'paymentDetails.status': 'paid',
            status: { $ne: 'cancelled' },
          },
        },
        {
          $group: {
            _id: null,
            revenue: { $sum: '$orderSummary.totalAmount' },
            orders: { $sum: 1 },
          },
        },
      ]),
      Order.aggregate([
        { $match: { status: { $ne: 'cancelled' } } },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
          },
        },
      ]),
      Order.countDocuments({ 'cancellation.status': 'pending' }),
      Order.countDocuments({ 'return.status': 'pending' }),
      SupportTicket.countDocuments({
        status: { $nin: ['resolved', 'closed'] },
      }),
      Order.find(notCancelled)
        .sort({ createdAt: -1 })
        .limit(8)
        .select('orderId status orderSummary.totalAmount paymentDetails.status createdAt')
        .lean(),
    ]);

    const vendors = vendorCounts[0] || {
      total: 0,
      approved: 0,
      pending: 0,
      suspended: 0,
    };

    const period = periodOrderStats[0] || { orders: 0, gmv: 0 };
    const paid = paidPeriodRevenue[0] || { revenue: 0, orders: 0 };

    const ordersByStatus = statusCounts.reduce<Record<string, number>>((acc, row) => {
      acc[String(row._id || 'unknown')] = row.count;
      return acc;
    }, {});

    return NextResponse.json({
      success: true,
      generatedAt: now.toISOString(),
      range: { label: '30d', start: rangeStart.toISOString(), end: now.toISOString() },
      kpis: {
        totalUsers,
        totalProducts,
        totalOrders: lifetimeOrders,
        vendors: {
          total: vendors.total,
          active: vendors.approved,
          pending: vendors.pending,
          suspended: vendors.suspended,
        },
        period30d: {
          orders: period.orders,
          gmv: period.gmv,
          paidOrders: paid.orders,
          paidRevenue: paid.revenue,
        },
        ordersByStatus,
        attention: {
          pendingVendors: vendors.pending,
          openTickets,
          pendingOrders: ordersByStatus.pending || 0,
          pendingCancellations,
          pendingReturns,
        },
      },
      recentOrders: recentOrders.map((o) => ({
        orderId: o.orderId,
        status: o.status,
        totalAmount: o.orderSummary?.totalAmount ?? 0,
        paymentStatus: o.paymentDetails?.status,
        createdAt: o.createdAt,
      })),
    });
  } catch (error) {
    console.error('GET /api/admin/dashboard error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to load dashboard' },
      { status: 500 }
    );
  }
}
