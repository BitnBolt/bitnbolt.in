import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const { orderId } = await params;
    await connectDB();

    const order = await Order.findOne({ orderId });
    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    if (String(order.userId) !== session.user.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }

    if (!order.invoice?.number) {
      order.invoice = {
        number: `INV-${order.orderId}`,
        url: `/orders/${order.orderId}/invoice`,
        generatedAt: new Date(),
      };
      await order.save();
    }

    return NextResponse.json({
      success: true,
      invoice: order.invoice,
    });
  } catch (error) {
    console.error('Invoice metadata error:', error);
    return NextResponse.json({ message: 'Failed to generate invoice metadata' }, { status: 500 });
  }
}
