import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import User from '@/models/User';
import { mailAsync, emailCustomerOrderStatus } from '@/lib/transactional-email';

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
      return NextResponse.json({ message: 'Please provide a return reason' }, { status: 400 });
    }

    await connectDB();

    const order = await Order.findOne({ orderId });
    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    if (String(order.userId) !== session.user.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }

    if (order.status !== 'delivered') {
      return NextResponse.json(
        { message: 'Returns can only be requested after delivery' },
        { status: 400 }
      );
    }

    if (order.return?.status === 'pending' || order.return?.status === 'approved') {
      return NextResponse.json({ message: 'A return request already exists for this order' }, { status: 400 });
    }

    order.return = {
      reason,
      requestedAt: new Date(),
      status: 'pending',
      refundStatus: order.paymentDetails.status === 'paid' ? 'pending' : undefined,
    };
    order.statusHistory.push({
      status: order.status,
      comment: `Return requested by customer: ${reason}`,
      updatedBy: 'customer',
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
        status: 'return requested',
        comment: reason,
      });
    });

    return NextResponse.json({
      success: true,
      order,
      message: 'Return request submitted. The seller will review it shortly.',
    });
  } catch (error) {
    console.error('Customer return request error:', error);
    return NextResponse.json({ message: 'Failed to request return' }, { status: 500 });
  }
}
