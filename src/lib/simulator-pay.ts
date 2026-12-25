import SimulatorOrder, { ISimulatorOrder } from '@/models/SimulatorOrder';
import User from '@/models/User';
import { getCashfreeClient } from '@/lib/cashfree';
import { grantModules } from '@/lib/simulator-access';
import type { SimulatorModuleId } from '@/lib/simulator-catalog';
import { emailSimulatorPurchase, mailAsync } from '@/lib/transactional-email';
import { notifyAsync } from '@/lib/telegram-notify';

export function simulatorDevPayEnabled() {
  return process.env.NODE_ENV !== 'production' && process.env.SIMULATOR_DEV_PAY === '1';
}

export async function settleSimulatorOrder(orderId: string): Promise<'paid' | 'pending' | 'not_found'> {
  const order = await SimulatorOrder.findOne({ orderId });
  if (!order) return 'not_found';
  if (order.status === 'paid') {
    await grantModules(String(order.userId), order.modules as SimulatorModuleId[]);
    return 'paid';
  }

  if (order.source === 'dev') return 'pending';

  const cashfree = await getCashfreeClient();
  const { data: cfOrder } = await cashfree.PGFetchOrder(orderId);
  if (cfOrder.order_status !== 'PAID') return 'pending';
  if (
    cfOrder.order_currency !== order.currency ||
    Math.abs(Number(cfOrder.order_amount) - order.amount) > 0.001
  ) {
    throw new Error(`Simulator payment amount mismatch for ${orderId}`);
  }

  let paymentId: string | undefined;
  try {
    const { data } = await cashfree.PGOrderFetchPayments(orderId);
    const success = (data || []).find((p) => String(p.payment_status) === 'SUCCESS');
    if (success?.cf_payment_id != null) paymentId = String(success.cf_payment_id);
  } catch (error) {
    console.error('Simulator payment id lookup failed:', error);
  }

  return markSimulatorOrderPaid(order, paymentId);
}

export async function markSimulatorOrderPaid(order: ISimulatorOrder, paymentId?: string) {
  const paid = await SimulatorOrder.findOneAndUpdate(
    { _id: order._id, status: { $ne: 'paid' } },
    {
      $set: {
        status: 'paid',
        paidAt: new Date(),
        ...(paymentId ? { cashfreePaymentId: paymentId } : {}),
      },
    },
    { new: true }
  );
  const current = paid || order;
  await grantModules(String(current.userId), current.modules as SimulatorModuleId[]);

  if (paid) {
    const user = await User.findById(current.userId).select('name email');
    if (user?.email) {
      mailAsync(() =>
        emailSimulatorPurchase({
          to: user.email,
          name: user.name,
          modules: current.modules,
          amount: current.amount,
          orderId: current.orderId,
        })
      );
    }
    notifyAsync({
      domain: 'payments',
      event: 'simulator.modules.paid',
      title: 'Simulator modules paid',
      body: `₹${current.amount} · ${current.modules.join(', ')} · ${current.orderId}`,
      severity: 'info',
      meta: { orderId: current.orderId, userId: String(current.userId) },
    });
  }
  return 'paid' as const;
}
