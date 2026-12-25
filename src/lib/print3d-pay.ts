import { getAppBaseUrl, getCashfreeClient, getCashfreeMode } from '@/lib/cashfree';
import PrintDownload from '@/models/PrintDownload';
import PrintOrder from '@/models/PrintOrder';

export const PRINT3D_ORDER_PREFIX = 'PRINT3D_';

async function createCashfreeSession(opts: {
  orderId: string;
  amount: number;
  customerId: string;
  name: string;
  email: string;
  phone: string;
  note: string;
  returnUrl: string;
}) {
  const cashfree = await getCashfreeClient();
  const phone = opts.phone.replace(/\D/g, '').slice(-10) || '9999999999';
  const { data } = await cashfree.PGCreateOrder({
    order_id: opts.orderId,
    order_amount: opts.amount,
    order_currency: 'INR',
    customer_details: {
      customer_id: opts.customerId,
      customer_phone: phone.length === 10 ? phone : '9999999999',
      customer_name: opts.name || 'BitnBolt customer',
      customer_email: opts.email,
    },
    order_meta: {
      return_url: opts.returnUrl,
      notify_url: `${getAppBaseUrl()}/api/payment/webhook/cashfree`,
    },
    order_note: opts.note,
  });
  if (!data.payment_session_id) throw new Error('Cashfree returned no payment session');
  return { paymentSessionId: data.payment_session_id, mode: await getCashfreeMode() };
}

export async function startDownloadPayment(download: { _id: unknown; amount: number; email: string; cashfreeOrderId?: string; cashfreePaymentSessionId?: string; status: string; save: () => Promise<unknown> }, user: { name?: string; phoneNumber?: string | null }) {
  if (download.status === 'paid') return { alreadyPaid: true as const };
  const orderId = download.cashfreeOrderId || `${PRINT3D_ORDER_PREFIX}DL_${String(download._id)}`;
  if (download.cashfreePaymentSessionId && download.cashfreeOrderId) {
    return { alreadyPaid: false as const, paymentSessionId: download.cashfreePaymentSessionId, mode: await getCashfreeMode(), id: String(download._id) };
  }
  const session = await createCashfreeSession({
    orderId,
    amount: download.amount,
    customerId: String(download._id),
    name: user.name || 'BitnBolt customer',
    email: download.email,
    phone: user.phoneNumber || '',
    note: 'BitnBolt Print 3D download',
    returnUrl: `${getAppBaseUrl()}`,
  });
  download.cashfreeOrderId = orderId;
  download.cashfreePaymentSessionId = session.paymentSessionId;
  await download.save();
  return { alreadyPaid: false as const, ...session, id: String(download._id) };
}

export async function startPrintOrderPayment(order: { _id: unknown; amount: number; email: string; name: string; phone: string; cashfreeOrderId?: string; cashfreePaymentSessionId?: string; status: string; save: () => Promise<unknown> }) {
  if (order.status !== 'payment_pending') return { alreadyPaid: true as const };
  const orderId = order.cashfreeOrderId || `${PRINT3D_ORDER_PREFIX}JOB_${String(order._id)}`;
  if (order.cashfreePaymentSessionId && order.cashfreeOrderId) {
    return { alreadyPaid: false as const, paymentSessionId: order.cashfreePaymentSessionId, mode: await getCashfreeMode(), id: String(order._id) };
  }
  const session = await createCashfreeSession({
    orderId,
    amount: order.amount,
    customerId: String(order._id),
    name: order.name,
    email: order.email,
    phone: order.phone,
    note: 'BitnBolt Print 3D order',
    returnUrl: `${getAppBaseUrl()}`,
  });
  order.cashfreeOrderId = orderId;
  order.cashfreePaymentSessionId = session.paymentSessionId;
  await order.save();
  return { alreadyPaid: false as const, ...session, id: String(order._id) };
}

export async function settlePrint3dPayment(cashfreeOrderId: string): Promise<'paid' | 'pending' | 'not_found'> {
  const cashfree = await getCashfreeClient();
  const { data } = await cashfree.PGFetchOrder(cashfreeOrderId);
  if (data.order_status !== 'PAID') return 'pending';

  const download = await PrintDownload.findOne({ cashfreeOrderId });
  if (download) {
    if (Math.abs(Number(data.order_amount) - download.amount) > 0.001) throw new Error('Print download amount mismatch');
    if (download.status !== 'paid') {
      download.status = 'paid';
      download.paidAt = new Date();
      await download.save();
    }
    return 'paid';
  }

  const order = await PrintOrder.findOne({ cashfreeOrderId });
  if (!order) return 'not_found';
  if (Math.abs(Number(data.order_amount) - order.amount) > 0.001) throw new Error('Print order amount mismatch');
  if (order.status === 'payment_pending') {
    order.status = 'paid';
    order.paidAt = new Date();
    await order.save();
  }
  return 'paid';
}
