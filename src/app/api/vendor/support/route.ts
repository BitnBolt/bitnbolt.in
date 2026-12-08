import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import SupportTicket from '@/models/SupportTicket';
import Vendor from '@/models/Vendor';
import { extractTokenFromHeader, verifyVendorToken } from '@/lib/vendor-jwt';
import { serializeTicket } from '@/lib/support-ticket';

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
    const status = searchParams.get('status');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '20', 10)));

    const filter: Record<string, unknown> = { vendorId: vendor._id };
    if (status) filter.status = status;

    const [tickets, total] = await Promise.all([
      SupportTicket.find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('userId', 'name email')
        .lean(),
      SupportTicket.countDocuments(filter),
    ]);

    return NextResponse.json({
      success: true,
      tickets: tickets.map((t) => {
        const user = t.userId as unknown as { _id?: unknown; name?: string; email?: string } | null;
        return serializeTicket(t as never, {
          buyer: user
            ? { _id: String(user._id || t.userId), name: user.name, email: user.email }
            : null,
        });
      }),
      pagination: {
        page,
        limit,
        total,
        pages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    console.error('GET /api/vendor/support error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load tickets' }, { status: 500 });
  }
}
