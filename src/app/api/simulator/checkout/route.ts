import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import SimulatorOrder from '@/models/SimulatorOrder';
import { getAppBaseUrl, getCashfreeClient, getCashfreeMode } from '@/lib/cashfree';

function siteBase(request: NextRequest) {
  const host = request.headers.get('host');
  if (host?.startsWith('localhost') || host?.startsWith('127.0.0.1')) return `http://${host}`;
  return getAppBaseUrl();
}
import {
  SIMULATOR_ORDER_PREFIX,
  customerFromRequest,
  deviceAllowed,
  getSimulatorPrices,
  requestDeviceId,
} from '@/lib/simulator-access';
import { modulesToGrant } from '@/lib/simulator-catalog';
import { simulatorDevPayEnabled } from '@/lib/simulator-pay';

export async function POST(request: NextRequest) {
  try {
    const auth = await customerFromRequest(request);
    if (!auth) {
      return NextResponse.json({ success: false, message: 'Please log in again' }, { status: 401 });
    }
    if (!deviceAllowed(auth.customer, requestDeviceId(request))) {
      return NextResponse.json({ success: false, message: 'This PC is not allowed for this account' }, { status: 409 });
    }
    if (auth.customer.blocked) {
      return NextResponse.json({ success: false, message: 'This account is blocked' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const requested = Array.isArray(body.modules) ? body.modules.map(String) : [];
    const modules = modulesToGrant(requested, auth.customer.modules);
    if (!modules.length) {
      return NextResponse.json({ success: false, message: 'Choose at least one module you do not already own' }, { status: 400 });
    }

    const { prices } = await getSimulatorPrices();
    const amount = modules.reduce((sum, id) => sum + prices[id], 0);
    const orderId = `${SIMULATOR_ORDER_PREFIX}${crypto.randomBytes(8).toString('hex')}`;
    const phone = String(auth.user.phoneNumber || '').replace(/\D/g, '').slice(-10);

    const order = await SimulatorOrder.create({
      orderId,
      userId: auth.customer.userId,
      modules,
      amount,
      source: simulatorDevPayEnabled() && body.devConfirm === true ? 'dev' : 'cashfree',
    });

    if (order.source === 'dev') {
      return NextResponse.json({
        success: true,
        data: {
          orderId,
          amount,
          modules,
          dev: true,
          payUrl: `${siteBase(request)}/simulator/pay?order=${encodeURIComponent(orderId)}`,
        },
      });
    }

    const cashfree = await getCashfreeClient();
    const { data } = await cashfree.PGCreateOrder({
      order_id: orderId,
      order_amount: amount,
      order_currency: 'INR',
      customer_details: {
        customer_id: String(auth.customer.userId),
        customer_phone: phone.length === 10 ? phone : '9999999999',
        customer_name: auth.user.name,
        customer_email: auth.user.email,
      },
      order_meta: {
        return_url: `${getAppBaseUrl()}/simulator/pay?order=${encodeURIComponent(orderId)}&payment=return`,
        notify_url: `${getAppBaseUrl()}/api/payment/webhook/cashfree`,
      },
      order_note: 'BitnBolt IoT Kit Simulator modules',
    });
    if (!data.payment_session_id) {
      order.status = 'failed';
      await order.save();
      return NextResponse.json({ success: false, message: 'Could not start payment' }, { status: 500 });
    }
    order.cashfreePaymentSessionId = data.payment_session_id;
    await order.save();

    return NextResponse.json({
      success: true,
      data: {
        orderId,
        amount,
        modules,
        mode: await getCashfreeMode(),
        paymentSessionId: data.payment_session_id,
        payUrl: `${siteBase(request)}/simulator/pay?order=${encodeURIComponent(orderId)}`,
      },
    });
  } catch (error) {
    console.error('POST /api/simulator/checkout', error);
    return NextResponse.json({ success: false, message: 'Could not start payment' }, { status: 500 });
  }
}
