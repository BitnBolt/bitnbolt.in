import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Product from '@/models/Products';
import { canAccessOrder, extractGuestToken } from '@/lib/order-access';

export async function POST(req: Request) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    const body = await req.json();
    const { orderId, guestToken: bodyGuestToken } = body as {
      orderId?: string;
      guestToken?: string;
    };
    const guestToken = extractGuestToken(req, bodyGuestToken);

    if (!session?.user?.id && !guestToken) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    if (!orderId) {
      return NextResponse.json({ message: 'Order ID is required' }, { status: 400 });
    }

    await connectDB();

    const order = await Order.findOne({ orderId });
    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    if (!canAccessOrder(order, session, guestToken)) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }

    if (order.paymentDetails.status !== 'pending') {
      return NextResponse.json(
        { message: 'Order payment status is not pending' },
        { status: 400 }
      );
    }

    try {
      const { adjustProductStock } = await import('@/lib/product-variants');
      for (const item of order.items) {
        await adjustProductStock(Product, item, 'restore');
      }
    } catch (stockError) {
      console.error('Failed to restore stock:', stockError);
      return NextResponse.json({ message: 'Failed to restore stock' }, { status: 500 });
    }

    order.status = 'cancelled';
    order.paymentDetails.status = 'failed';
    order.statusHistory.push({
      status: 'cancelled',
      comment: 'Payment failed - stock restored',
      timestamp: new Date(),
    });

    await order.save();

    return NextResponse.json({
      success: true,
      message: 'Payment failure handled and stock restored',
      orderId: order.orderId,
    });
  } catch (error) {
    console.error('Payment failure handling error:', error);
    return NextResponse.json({ message: 'Failed to handle payment failure' }, { status: 500 });
  }
}
