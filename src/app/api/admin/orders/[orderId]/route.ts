import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Product from '@/models/Products';
import Admin from '@/models/Admin';
import User from '@/models/User';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageOrders, restoreOrderStock } from '@/lib/admin-rbac';
import { auditAsync } from '@/lib/admin-audit';
import { mailAsync, emailCustomerOrderStatus } from '@/lib/transactional-email';

const ALLOWED_STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'returned',
] as const;

async function requireOrdersAdmin(request: NextRequest) {
  const token = extractAdminToken(request);
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }

  const payload = verifyAdminToken(token);
  if (!payload) {
    return { error: NextResponse.json({ success: false, message: 'Invalid or expired token' }, { status: 401 }) };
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

  return { payload, admin };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const auth = await requireOrdersAdmin(request);
    if ('error' in auth && auth.error) return auth.error;

    const { orderId } = await params;
    const order = await Order.findOne({ orderId })
      .populate('items.productId', 'name images slug stock')
      .populate('items.vendorId', 'shopName seller_name email phone')
      .populate('userId', 'name email phoneNumber')
      .lean();

    if (!order) {
      return NextResponse.json({ success: false, message: 'Order not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, order });
  } catch (error) {
    console.error('Admin order detail error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load order' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const auth = await requireOrdersAdmin(request);
    if ('error' in auth && auth.error) return auth.error;
    const { admin } = auth as {
      admin: { _id: { toString(): string }; admin_name?: string; email?: string };
    };

    const { orderId } = await params;
    const body = await request.json();
    const {
      status,
      comment,
      confirmCodPaid,
      markRefunded,
      cancellationAction,
      returnAction,
      refundStatus,
    } = body as {
      status?: string;
      comment?: string;
      confirmCodPaid?: boolean;
      markRefunded?: boolean;
      cancellationAction?: 'approve' | 'reject';
      returnAction?: 'approve' | 'reject';
      refundStatus?: 'pending' | 'processed' | 'completed';
    };

    const order = await Order.findOne({ orderId });
    if (!order) {
      return NextResponse.json({ success: false, message: 'Order not found' }, { status: 404 });
    }

    const actor = admin.admin_name || admin.email || 'admin';
    const previousStatus = order.status;

    if (confirmCodPaid) {
      if (order.paymentDetails.method !== 'cod') {
        return NextResponse.json(
          { success: false, message: 'Order is not COD' },
          { status: 400 }
        );
      }
      order.paymentDetails.status = 'paid';
      order.paymentDetails.paidAt = new Date();
      if (order.status === 'pending') {
        order.status = 'confirmed';
      }
      order.statusHistory.push({
        status: order.status,
        comment: comment || 'COD payment confirmed by admin',
        updatedBy: actor,
        timestamp: new Date(),
      });
    }

    if (markRefunded) {
      order.paymentDetails.status = 'refunded';
      if (order.cancellation) {
        order.cancellation.refundStatus = refundStatus || 'completed';
      }
      if (order.return) {
        order.return.refundStatus = refundStatus || 'completed';
      }
      order.statusHistory.push({
        status: order.status,
        comment: comment || 'Payment marked as refunded by admin',
        updatedBy: actor,
        timestamp: new Date(),
      });
    }

    if (cancellationAction && order.cancellation) {
      if (order.cancellation.status !== 'pending') {
        return NextResponse.json(
          { success: false, message: 'Cancellation is not pending' },
          { status: 400 }
        );
      }
      order.cancellation.status = cancellationAction === 'approve' ? 'approved' : 'rejected';
      order.cancellation.processedAt = new Date();
      if (cancellationAction === 'approve') {
        if (previousStatus !== 'cancelled') {
          await restoreOrderStock(order.items, Product);
        }
        order.status = 'cancelled';
        if (order.paymentDetails.status === 'paid') {
          order.cancellation.refundStatus = order.cancellation.refundStatus || 'pending';
        }
      }
      order.statusHistory.push({
        status: order.status,
        comment:
          comment ||
          (cancellationAction === 'approve'
            ? 'Cancellation approved by admin'
            : 'Cancellation rejected by admin'),
        updatedBy: actor,
        timestamp: new Date(),
      });
    }

    if (returnAction && order.return) {
      if (order.return.status !== 'pending') {
        return NextResponse.json(
          { success: false, message: 'Return is not pending' },
          { status: 400 }
        );
      }
      order.return.status = returnAction === 'approve' ? 'approved' : 'rejected';
      order.return.processedAt = new Date();
      if (returnAction === 'approve') {
        order.status = 'returned';
        if (order.paymentDetails.status === 'paid') {
          order.return.refundStatus = order.return.refundStatus || 'pending';
        }
      }
      order.statusHistory.push({
        status: order.status,
        comment:
          comment ||
          (returnAction === 'approve' ? 'Return approved by admin' : 'Return rejected by admin'),
        updatedBy: actor,
        timestamp: new Date(),
      });
    }

    if (status) {
      if (!ALLOWED_STATUSES.includes(status as (typeof ALLOWED_STATUSES)[number])) {
        return NextResponse.json({ success: false, message: 'Invalid status' }, { status: 400 });
      }

      if (status === 'cancelled' && previousStatus !== 'cancelled') {
        await restoreOrderStock(order.items, Product);
        order.cancellation = {
          reason: comment || 'Cancelled by admin',
          requestedBy: 'admin',
          requestedAt: new Date(),
          status: 'approved',
          processedAt: new Date(),
          refundStatus: order.paymentDetails.status === 'paid' ? 'pending' : undefined,
        };
      }

      if (status === 'returned' && previousStatus !== 'returned') {
        order.return = {
          reason: comment || 'Marked returned by admin',
          requestedAt: order.return?.requestedAt || new Date(),
          status: 'approved',
          processedAt: new Date(),
          refundStatus: order.paymentDetails.status === 'paid' ? 'pending' : undefined,
        };
      }

      order.status = status as typeof order.status;
      order.statusHistory.push({
        status,
        comment: comment || `Status updated to ${status} by admin`,
        updatedBy: actor,
        timestamp: new Date(),
      });
    }

    await order.save();

    let customerStatus: string | undefined;
    if (cancellationAction === 'approve' || (status === 'cancelled' && previousStatus !== 'cancelled')) {
      customerStatus = 'cancelled';
    } else if (cancellationAction === 'reject') {
      customerStatus = 'cancellation rejected';
    } else if (returnAction === 'approve' || (status === 'returned' && previousStatus !== 'returned')) {
      customerStatus = 'returned';
    } else if (returnAction === 'reject') {
      customerStatus = 'return rejected';
    }

    if (customerStatus) {
      const statusLabel = customerStatus;
      mailAsync(async () => {
        const user = await User.findById(order.userId).select('email name');
        if (!user?.email) return;
        await emailCustomerOrderStatus({
          to: user.email,
          name: user.name || order.shippingAddress?.fullName,
          orderId,
          status: statusLabel,
          comment,
        });
      });
    }

    const parts: string[] = [];
    if (confirmCodPaid) parts.push('confirmed COD paid');
    if (markRefunded) parts.push('marked refunded');
    if (cancellationAction) parts.push(`${cancellationAction}d cancellation`);
    if (returnAction) parts.push(`${returnAction}d return`);
    if (status) parts.push(`status → ${status}`);
    auditAsync({
      admin,
      action: 'order.update',
      resourceType: 'order',
      resourceId: orderId,
      summary: `Order ${orderId}: ${parts.join(', ') || 'updated'}`,
      meta: {
        previousStatus,
        status: order.status,
        confirmCodPaid: Boolean(confirmCodPaid),
        markRefunded: Boolean(markRefunded),
        cancellationAction: cancellationAction || null,
        returnAction: returnAction || null,
        comment: comment || null,
      },
      request,
    });

    const refreshed = await Order.findOne({ orderId })
      .populate('items.productId', 'name images slug stock')
      .populate('items.vendorId', 'shopName seller_name email phone')
      .populate('userId', 'name email phoneNumber')
      .lean();

    return NextResponse.json({ success: true, order: refreshed });
  } catch (error) {
    console.error('Admin order update error:', error);
    return NextResponse.json({ success: false, message: 'Failed to update order' }, { status: 500 });
  }
}
