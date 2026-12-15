import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Product from '@/models/Products';
import Vendor from '@/models/Vendor';
import { extractVendorToken, verifyVendorToken } from '@/lib/vendor-jwt';
import { restoreVendorOrderStock } from '@/lib/admin-rbac';
import User from '@/models/User';
import { mailAsync, emailCustomerOrderStatus } from '@/lib/transactional-email';

function getVendorFromAuth(req: NextRequest) {
  const token = extractVendorToken(req);
  if (!token) {
    return { error: NextResponse.json({ message: 'Unauthorized' }, { status: 401 }) };
  }

  const decoded = verifyVendorToken(token);
  if (!decoded) {
    return { error: NextResponse.json({ message: 'Invalid token' }, { status: 401 }) };
  }

  return { decoded };
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const auth = getVendorFromAuth(req);
    if ('error' in auth && auth.error) return auth.error;
    const { decoded } = auth as { decoded: { email: string } };

    const { orderId } = await params;
    const body = await req.json();
    const action = body.action as 'approve' | 'reject';
    const comment = typeof body.comment === 'string' ? body.comment.trim() : '';

    if (action !== 'approve' && action !== 'reject') {
      return NextResponse.json({ message: 'action must be approve or reject' }, { status: 400 });
    }

    await connectDB();

    const vendor = await Vendor.findOne({ email: decoded.email });
    if (!vendor) {
      return NextResponse.json({ message: 'Vendor not found' }, { status: 404 });
    }

    const order = await Order.findOne({ orderId });
    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    const vendorKey = String(vendor._id);
    const hasVendorItems = order.items.some((item: { vendorId?: unknown }) => String(item.vendorId) === vendorKey);
    if (!hasVendorItems) {
      return NextResponse.json({ message: 'No items found for this vendor in this order' }, { status: 404 });
    }

    if (!order.return || order.return.status !== 'pending') {
      return NextResponse.json({ message: 'No pending return request on this order' }, { status: 400 });
    }

    order.return.status = action === 'approve' ? 'approved' : 'rejected';
    order.return.processedAt = new Date();

    if (action === 'approve') {
      order.status = 'returned';
      await restoreVendorOrderStock(order.items, vendorKey, Product);
      if (order.paymentDetails.status === 'paid') {
        order.return.refundStatus = order.return.refundStatus || 'pending';
      }
    }

    order.statusHistory.push({
      status: order.status,
      comment:
        comment ||
        (action === 'approve'
          ? `Return approved by vendor ${vendor.shopName || vendor.seller_name || vendor.email}`
          : `Return rejected by vendor ${vendor.shopName || vendor.seller_name || vendor.email}`),
      updatedBy: String(vendor.shopName || vendor.seller_name || vendor.email),
      timestamp: new Date(),
    });

    await order.save();

    mailAsync(async () => {
      const user = await User.findById(order.userId).select('email name');
      if (!user?.email) return;
      await emailCustomerOrderStatus({
        to: user.email,
        name: user.name || order.shippingAddress?.fullName,
        orderId: order.orderId,
        status: action === 'approve' ? 'returned' : 'return rejected',
        comment,
      });
    });

    return NextResponse.json({
      success: true,
      order,
      message: action === 'approve' ? 'Return approved' : 'Return rejected',
    });
  } catch (error) {
    console.error('Vendor return action error:', error);
    return NextResponse.json({ message: 'Failed to process return' }, { status: 500 });
  }
}
