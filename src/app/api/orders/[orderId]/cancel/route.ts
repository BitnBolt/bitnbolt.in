import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Product from '@/models/Products';
import User from '@/models/User';
import { restoreOrderStock } from '@/lib/admin-rbac';
import { mailAsync, emailCustomerOrderStatus } from '@/lib/transactional-email';

const AUTO_APPROVE_STATUSES = new Set(['pending', 'confirmed']);
const REQUESTABLE_STATUSES = new Set(['pending', 'confirmed', 'processing']);

export async function POST(
  req: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const { orderId } = await params;
    const body = await req.json().catch(() => ({}));
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

    if (!reason || reason.length < 3) {
      return NextResponse.json({ message: 'Please provide a cancellation reason' }, { status: 400 });
    }

    await connectDB();

    const order = await Order.findOne({ orderId });
    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    if (String(order.userId) !== session.user.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }

    if (order.status === 'cancelled') {
      return NextResponse.json({ message: 'Order is already cancelled' }, { status: 400 });
    }

    if (order.cancellation?.status === 'pending') {
      return NextResponse.json({ message: 'Cancellation already requested' }, { status: 400 });
    }

    if (!REQUESTABLE_STATUSES.has(order.status)) {
      return NextResponse.json(
        { message: 'This order can no longer be cancelled. Request a return after delivery if needed.' },
        { status: 400 }
      );
    }

    const autoApprove = AUTO_APPROVE_STATUSES.has(order.status);

    if (autoApprove) {
      await restoreOrderStock(order.items, Product);
      order.status = 'cancelled';
      order.cancellation = {
        reason,
        requestedBy: 'user',
        requestedAt: new Date(),
        status: 'approved',
        processedAt: new Date(),
        refundStatus: order.paymentDetails.status === 'paid' ? 'pending' : undefined,
      };
      order.statusHistory.push({
        status: 'cancelled',
        comment: `Customer cancelled: ${reason}`,
        updatedBy: 'customer',
        timestamp: new Date(),
      });
    } else {
      order.cancellation = {
        reason,
        requestedBy: 'user',
        requestedAt: new Date(),
        status: 'pending',
        refundStatus: order.paymentDetails.status === 'paid' ? 'pending' : undefined,
      };
      order.statusHistory.push({
        status: order.status,
        comment: `Cancellation requested by customer: ${reason}`,
        updatedBy: 'customer',
        timestamp: new Date(),
      });
    }

    await order.save();

    mailAsync(async () => {
      const user = await User.findById(order.userId).select('email name');
      if (!user?.email) return;
      await emailCustomerOrderStatus({
        to: user.email,
        name: user.name || order.shippingAddress?.fullName,
        orderId: order.orderId,
        status: autoApprove ? 'cancelled' : 'cancellation requested',
        comment: reason,
      });
    });

    return NextResponse.json({
      success: true,
      order,
      message: autoApprove
        ? 'Order cancelled successfully'
        : 'Cancellation request submitted for review',
    });
  } catch (error) {
    console.error('Customer cancel order error:', error);
    return NextResponse.json({ message: 'Failed to cancel order' }, { status: 500 });
  }
}
