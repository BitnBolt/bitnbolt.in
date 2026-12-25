import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import SimulatorOrder from '@/models/SimulatorOrder';
import { customerFromRequest } from '@/lib/simulator-access';
import { getCashfreeMode } from '@/lib/cashfree';
import { settleSimulatorOrder, simulatorDevPayEnabled } from '@/lib/simulator-pay';

async function canSee(request: NextRequest, userId: string) {
  const auth = await customerFromRequest(request);
  if (auth && String(auth.customer.userId) === userId) return true;
  const session = await getServerSession(authOptions);
  return session?.user?.id === userId;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await params;
    const order = await SimulatorOrder.findOne({ orderId });
    if (!order || !(await canSee(request, String(order.userId)))) {
      return NextResponse.json({ success: false, message: 'Order not found' }, { status: 404 });
    }
    if (order.status !== 'paid' && order.source === 'cashfree') {
      await settleSimulatorOrder(orderId).catch((error) => console.error(error));
    }
    const fresh = await SimulatorOrder.findOne({ orderId });
    return NextResponse.json({
      success: true,
      data: {
        orderId,
        status: fresh?.status,
        amount: fresh?.amount,
        modules: fresh?.modules,
        dev: fresh?.source === 'dev' && simulatorDevPayEnabled(),
        mode: await getCashfreeMode(),
        paymentSessionId: fresh?.status === 'created' ? fresh.cashfreePaymentSessionId : undefined,
      },
    });
  } catch (error) {
    console.error('GET simulator order', error);
    return NextResponse.json({ success: false, message: 'Could not load order' }, { status: 500 });
  }
}
