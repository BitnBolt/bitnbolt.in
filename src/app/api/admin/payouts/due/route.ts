import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import Order from '@/models/Order';
import Payout from '@/models/Payout';
import Vendor from '@/models/Vendor';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { canManagePayments } from '@/lib/admin-rbac';

/**
 * Manual monitoring view:
 * earned = sum(basePrice * qty) for delivered items per vendor
 * paid = sum of recorded payout amounts
 * due = max(0, earned - paid)
 */
export async function GET(request: NextRequest) {
  try {
    const token = extractTokenFromHeader(request.headers.get('authorization'));
    if (!token) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }
    const payload = verifyAdminToken(token);
    if (!payload) {
      return NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 });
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

    const earnedRows = await Order.aggregate([
      { $match: { status: 'delivered' } },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.vendorId',
          earned: { $sum: { $multiply: ['$items.basePrice', '$items.quantity'] } },
          deliveredOrders: { $addToSet: '$orderId' },
          itemCount: { $sum: '$items.quantity' },
        },
      },
    ]);

    const paidRows = await Payout.aggregate([
      {
        $group: {
          _id: '$vendorId',
          paid: { $sum: '$amount' },
          payoutCount: { $sum: 1 },
          lastPaidAt: { $max: '$paidAt' },
        },
      },
    ]);

    const paidMap = new Map(
      paidRows.map((row) => [String(row._id), row as { paid: number; payoutCount: number; lastPaidAt?: Date }])
    );

    const vendorIds = [
      ...new Set([
        ...earnedRows.map((r) => String(r._id)),
        ...paidRows.map((r) => String(r._id)),
      ]),
    ].filter((id) => mongoose.Types.ObjectId.isValid(id));

    const vendors = await Vendor.find({ _id: { $in: vendorIds } })
      .select('shopName seller_name email phone payoutAccount approved suspended')
      .lean();
    const vendorMap = new Map(vendors.map((v) => [String(v._id), v]));

    const rows = vendorIds
      .map((id) => {
        const earnedRow = earnedRows.find((r) => String(r._id) === id);
        const paidRow = paidMap.get(id);
        const earned = Number(earnedRow?.earned) || 0;
        const paid = Number(paidRow?.paid) || 0;
        const due = Math.max(0, Math.round((earned - paid) * 100) / 100);
        const vendor = vendorMap.get(id);
        return {
          vendorId: id,
          shopName: vendor?.shopName || 'Unknown',
          seller_name: vendor?.seller_name,
          email: vendor?.email,
          phone: vendor?.phone,
          payoutAccount: vendor?.payoutAccount,
          approved: vendor?.approved,
          suspended: vendor?.suspended,
          earned: Math.round(earned * 100) / 100,
          paid: Math.round(paid * 100) / 100,
          due,
          deliveredOrderCount: earnedRow?.deliveredOrders?.length || 0,
          payoutCount: paidRow?.payoutCount || 0,
          lastPaidAt: paidRow?.lastPaidAt || null,
        };
      })
      .sort((a, b) => b.due - a.due);

    const totals = rows.reduce(
      (acc, row) => {
        acc.earned += row.earned;
        acc.paid += row.paid;
        acc.due += row.due;
        return acc;
      },
      { earned: 0, paid: 0, due: 0 }
    );

    return NextResponse.json({
      success: true,
      totals: {
        earned: Math.round(totals.earned * 100) / 100,
        paid: Math.round(totals.paid * 100) / 100,
        due: Math.round(totals.due * 100) / 100,
      },
      vendors: rows,
    });
  } catch (error) {
    console.error('Admin payouts due error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load payout dues' }, { status: 500 });
  }
}
