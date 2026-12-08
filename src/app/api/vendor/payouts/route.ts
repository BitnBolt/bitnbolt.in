import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Payout from '@/models/Payout';
import Vendor from '@/models/Vendor';
import { extractTokenFromHeader, verifyVendorToken } from '@/lib/vendor-jwt';

export async function GET(request: NextRequest) {
  try {
    const token = extractTokenFromHeader(request.headers.get('authorization'));
    if (!token) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const payload = verifyVendorToken(token);
    if (!payload) {
      return NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 });
    }

    await connectDB();
    const vendor = await Vendor.findById(payload.vendorId).select('_id');
    if (!vendor) {
      return NextResponse.json({ success: false, message: 'Vendor not found' }, { status: 404 });
    }

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '20', 10)));

    const filter = { vendorId: vendor._id };
    const [payouts, total] = await Promise.all([
      Payout.find(filter)
        .sort({ paidAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select('amount currency method utr paidAt notes orderIds status createdAt')
        .lean(),
      Payout.countDocuments(filter),
    ]);

    const paidTotal = await Payout.aggregate([
      { $match: { vendorId: vendor._id } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);

    return NextResponse.json({
      success: true,
      payouts,
      paidTotal: paidTotal[0]?.total || 0,
      pagination: {
        page,
        limit,
        total,
        pages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    console.error('Vendor payouts list error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load payouts' }, { status: 500 });
  }
}
