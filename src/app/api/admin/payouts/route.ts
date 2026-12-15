import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import Vendor from '@/models/Vendor';
import Payout from '@/models/Payout';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManagePayments } from '@/lib/admin-rbac';
import { auditAsync } from '@/lib/admin-audit';
import { mailAsync, emailVendorPayout } from '@/lib/transactional-email';

async function requirePaymentsAdmin(request: NextRequest) {
  const token = extractAdminToken(request);
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const payload = verifyAdminToken(token);
  if (!payload) {
    return { error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }) };
  }
  if (!canManagePayments(payload)) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Forbidden: manage_payments permission required' },
        { status: 403 }
      ),
    };
  }
  await connectDB();
  const admin = await Admin.findById(payload.adminId);
  if (!admin || !admin.isActive) {
    return { error: NextResponse.json({ success: false, message: 'Admin not found' }, { status: 404 }) };
  }
  return { payload, admin };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requirePaymentsAdmin(request);
    if ('error' in auth && auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const vendorId = searchParams.get('vendorId');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20', 10)));

    const filter: Record<string, unknown> = {};
    if (vendorId && mongoose.Types.ObjectId.isValid(vendorId)) {
      filter.vendorId = new mongoose.Types.ObjectId(vendorId);
    }

    const [payouts, total] = await Promise.all([
      Payout.find(filter)
        .sort({ paidAt: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('vendorId', 'shopName seller_name email payoutAccount')
        .lean(),
      Payout.countDocuments(filter),
    ]);

    return NextResponse.json({
      success: true,
      payouts,
      pagination: {
        page,
        limit,
        total,
        pages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    console.error('Admin payouts list error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load payouts' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requirePaymentsAdmin(request);
    if ('error' in auth && auth.error) return auth.error;
    const { admin } = auth as {
      admin: { _id: mongoose.Types.ObjectId; admin_name?: string; email?: string };
    };

    const body = await request.json();
    const vendorId = String(body.vendorId || '');
    const amount = Number(body.amount);
    const method =
      body.method === 'upi' || body.method === 'other' ? body.method : 'bank_transfer';
    const utr = body.utr ? String(body.utr).trim() : undefined;
    const notes = body.notes ? String(body.notes).trim() : undefined;
    const paidAt = body.paidAt ? new Date(body.paidAt) : new Date();
    const orderIds = Array.isArray(body.orderIds)
      ? body.orderIds.map((id: unknown) => String(id).trim()).filter(Boolean)
      : typeof body.orderIds === 'string'
        ? body.orderIds
            .split(/[,\s]+/)
            .map((id: string) => id.trim())
            .filter(Boolean)
        : [];

    if (!mongoose.Types.ObjectId.isValid(vendorId)) {
      return NextResponse.json({ success: false, message: 'Valid vendorId is required' }, { status: 400 });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ success: false, message: 'Amount must be greater than 0' }, { status: 400 });
    }
    if (Number.isNaN(paidAt.getTime())) {
      return NextResponse.json({ success: false, message: 'Invalid paidAt date' }, { status: 400 });
    }

    const vendor = await Vendor.findById(vendorId).select('_id shopName seller_name email');
    if (!vendor) {
      return NextResponse.json({ success: false, message: 'Vendor not found' }, { status: 404 });
    }

    const payout = await Payout.create({
      vendorId: vendor._id,
      amount,
      currency: 'INR',
      method,
      utr,
      paidAt,
      notes,
      orderIds,
      status: 'recorded',
      recordedBy: admin._id,
      recordedByName: admin.admin_name || admin.email || 'admin',
    });

    const populated = await Payout.findById(payout._id)
      .populate('vendorId', 'shopName seller_name email payoutAccount')
      .lean();

    auditAsync({
      admin,
      action: 'payout.record',
      resourceType: 'payout',
      resourceId: String(payout._id),
      summary: `Recorded payout ₹${amount} to ${vendor.shopName || vendor.seller_name || vendorId}`,
      meta: { vendorId, amount, method, utr, paidAt },
      request,
    });

    if (vendor.email) {
      mailAsync(() =>
        emailVendorPayout({
          to: vendor.email,
          name: vendor.seller_name || vendor.shopName,
          amount,
          reference: utr,
          note: notes,
        })
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Payout recorded',
        payout: populated,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Admin create payout error:', error);
    return NextResponse.json({ success: false, message: 'Failed to record payout' }, { status: 500 });
  }
}
