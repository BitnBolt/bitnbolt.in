import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import SupportTicket from '@/models/SupportTicket';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageOrders } from '@/lib/admin-rbac';
import { serializeTicket } from '@/lib/support-ticket';

async function requireOrdersAdmin(request: NextRequest) {
  const token = extractTokenFromHeader(request.headers.get('authorization'));
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const payload = verifyAdminToken(token);
  if (!payload) {
    return { error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }) };
  }
  if (!canManageOrders(payload)) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Forbidden: manage_orders permission required' },
        { status: 403 }
      ),
    };
  }
  await connectDB();
  const admin = await Admin.findById(payload.adminId);
  if (!admin || !admin.isActive) {
    return { error: NextResponse.json({ success: false, message: 'Admin not found' }, { status: 404 }) };
  }
  return { admin };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireOrdersAdmin(request);
    if ('error' in auth && auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '30', 10)));

    const filter: Record<string, unknown> = {};
    if (status) filter.status = status;

    const [tickets, total] = await Promise.all([
      SupportTicket.find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('userId', 'name email')
        .populate('vendorId', 'shopName seller_name email')
        .lean(),
      SupportTicket.countDocuments(filter),
    ]);

    return NextResponse.json({
      success: true,
      tickets: tickets.map((t) => {
        const user = t.userId as unknown as { _id?: unknown; name?: string; email?: string } | null;
        const vendor = t.vendorId as unknown as {
          _id?: unknown;
          shopName?: string;
          seller_name?: string;
          email?: string;
        } | null;
        return serializeTicket(t as never, {
          buyer: user
            ? { _id: String(user._id || t.userId), name: user.name, email: user.email }
            : null,
          vendor: vendor
            ? {
                _id: String(vendor._id || t.vendorId),
                shopName: vendor.shopName,
                seller_name: vendor.seller_name,
                email: vendor.email,
              }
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
    console.error('GET /api/admin/support error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load tickets' }, { status: 500 });
  }
}
