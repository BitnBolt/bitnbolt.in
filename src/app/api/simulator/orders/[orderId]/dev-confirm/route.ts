import { NextRequest, NextResponse } from 'next/server';
import SimulatorOrder from '@/models/SimulatorOrder';
import { customerFromRequest } from '@/lib/simulator-access';
import { markSimulatorOrderPaid, simulatorDevPayEnabled } from '@/lib/simulator-pay';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';

/** Local development only. Production always verifies Cashfree. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  if (!simulatorDevPayEnabled()) {
    return NextResponse.json({ success: false, message: 'Not available' }, { status: 404 });
  }
  const { orderId } = await params;
  const order = await SimulatorOrder.findOne({ orderId, source: 'dev' });
  if (!order) {
    return NextResponse.json({ success: false, message: 'Order not found' }, { status: 404 });
  }
  const auth = await customerFromRequest(request);
  const session = await getServerSession(authOptions);
  const userId = auth ? String(auth.customer.userId) : session?.user?.id;
  if (userId !== String(order.userId)) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }
  await markSimulatorOrderPaid(order, 'dev');
  return NextResponse.json({ success: true, data: { status: 'paid', dev: true } });
}
