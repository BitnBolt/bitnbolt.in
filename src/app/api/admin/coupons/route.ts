import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import Coupon from '@/models/Coupon';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { auditAsync } from '@/lib/admin-audit';

async function requireAdmin(request: NextRequest) {
  const token = extractTokenFromHeader(request.headers.get('authorization'));
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const payload = verifyAdminToken(token);
  if (!payload) {
    return { error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }) };
  }
  if (payload.role !== 'super_admin' && !payload.permissions?.includes('manage_settings')) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Forbidden: manage_settings permission required' },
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
    const auth = await requireAdmin(request);
    if ('error' in auth && auth.error) return auth.error;

    const coupons = await Coupon.find({}).sort({ createdAt: -1 }).lean();
    return NextResponse.json({ success: true, coupons });
  } catch (error) {
    console.error('Admin coupons list error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load coupons' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdmin(request);
    if ('error' in auth && auth.error) return auth.error;
    const { admin } = auth as {
      admin: { _id: { toString(): string }; admin_name?: string; email?: string };
    };

    const body = await request.json();
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    const type = body.type === 'flat' ? 'flat' : 'percent';
    const value = Number(body.value);
    const minOrderAmount = Number(body.minOrderAmount) || 0;
    const maxDiscount = body.maxDiscount != null ? Number(body.maxDiscount) : undefined;
    const usageLimit = body.usageLimit != null ? Number(body.usageLimit) : undefined;
    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : undefined;

    if (!code || code.length < 3) {
      return NextResponse.json({ success: false, message: 'Code must be at least 3 characters' }, { status: 400 });
    }
    if (!Number.isFinite(value) || value <= 0) {
      return NextResponse.json({ success: false, message: 'Value must be greater than 0' }, { status: 400 });
    }
    if (type === 'percent' && value > 100) {
      return NextResponse.json({ success: false, message: 'Percent value cannot exceed 100' }, { status: 400 });
    }

    const coupon = await Coupon.create({
      code,
      type,
      value,
      minOrderAmount,
      maxDiscount,
      usageLimit,
      expiresAt,
      isActive: body.isActive !== false,
    });

    auditAsync({
      admin,
      action: 'coupon.create',
      resourceType: 'coupon',
      resourceId: String(coupon._id),
      summary: `Created coupon ${code} (${type} ${value})`,
      meta: { code, type, value, minOrderAmount, maxDiscount, usageLimit },
      request,
    });

    return NextResponse.json({ success: true, coupon }, { status: 201 });
  } catch (error: unknown) {
    if ((error as { code?: number })?.code === 11000) {
      return NextResponse.json({ success: false, message: 'Coupon code already exists' }, { status: 409 });
    }
    console.error('Admin create coupon error:', error);
    return NextResponse.json({ success: false, message: 'Failed to create coupon' }, { status: 500 });
  }
}
