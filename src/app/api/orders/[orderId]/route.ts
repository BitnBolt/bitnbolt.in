import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import { canAccessOrder, extractGuestToken } from '@/lib/order-access';

export async function GET(
  req: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    const guestToken = extractGuestToken(req);

    if (!session?.user?.id && !guestToken) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const { orderId } = await params;

    await connectDB();

    const order = await Order.findOne({ orderId })
      .populate('items.productId', 'name images slug description')
      .populate('items.vendorId', 'shopName businessName seller_name email phone')
      .populate('userId', 'name email phoneNumber');

    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    if (!canAccessOrder(order, session, guestToken)) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }

    const payload = order.toObject();
    // Never expose guest token in API responses
    delete (payload as { guestAccessToken?: string }).guestAccessToken;

    return NextResponse.json({
      success: true,
      order: payload,
      access: session?.user?.id ? 'session' : 'guest',
    });
  } catch (error) {
    console.error('Get order details error:', error);
    return NextResponse.json(
      { message: 'Failed to fetch order details' },
      { status: 500 }
    );
  }
}
