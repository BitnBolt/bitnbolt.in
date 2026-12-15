import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Vendor from '@/models/Vendor';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { actorFromToken, auditAsync } from '@/lib/admin-audit';
import { mailAsync, emailVendorSuspended } from '@/lib/transactional-email';

export async function PUT(request: NextRequest) {
  try {
    await connectDB();

    const token = extractAdminToken(request);
    if (!token) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const decoded = verifyAdminToken(token);
    if (!decoded) {
      return NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 });
    }

    const { vendorId, suspended, reason } = await request.json();

    if (!vendorId || typeof suspended !== 'boolean') {
      return NextResponse.json(
        { success: false, message: 'Vendor ID and suspension status are required' },
        { status: 400 }
      );
    }

    // Find and update vendor
    const vendor = await Vendor.findById(vendorId);
    if (!vendor) {
      return NextResponse.json(
        { success: false, message: 'Vendor not found' },
        { status: 404 }
      );
    }

    vendor.suspended = suspended;
    if (suspended && reason) {
      vendor.suspensionReason = reason;
    } else if (!suspended) {
      vendor.suspensionReason = null;
    }
    vendor.updatedAt = new Date();
    await vendor.save();

    auditAsync({
      admin: actorFromToken(decoded),
      action: suspended ? 'vendor.suspend' : 'vendor.activate',
      resourceType: 'vendor',
      resourceId: String(vendor._id),
      summary: `${suspended ? 'Suspended' : 'Activated'} vendor ${vendor.shopName || vendor.email}`,
      meta: { reason: reason || null },
      request,
    });

    if (vendor.email) {
      mailAsync(() =>
        emailVendorSuspended({
          to: vendor.email,
          name: vendor.seller_name,
          shopName: vendor.shopName,
          suspended,
          reason,
        })
      );
    }

    return NextResponse.json({
      success: true,
      message: `Vendor ${suspended ? 'suspended' : 'activated'} successfully`,
      data: { vendor }
    });

  } catch (error) {
    console.error('Error updating vendor suspension:', error);
    return NextResponse.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
} 