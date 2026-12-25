import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Product from '@/models/Products';
import User from '@/models/User';
import { verifyCashfreeWebhookSignature } from '@/lib/cashfree';
import { notifyAsync, reportSystemErrorAsync } from '@/lib/telegram-notify';
import {
  mailAsync,
  emailCustomerPaymentUpdate,
  emailVendorNewOrder,
} from '@/lib/transactional-email';
import Vendor from '@/models/Vendor';
import { CAREER_ORDER_PREFIX, settleCertificatePayment } from '@/lib/career-payments';
import { SIMULATOR_ORDER_PREFIX } from '@/lib/simulator-access';
import { settleSimulatorOrder } from '@/lib/simulator-pay';
import { PRINT3D_ORDER_PREFIX, settlePrint3dPayment } from '@/lib/print3d-pay';

type CashfreeWebhookPayload = {
  type?: string;
  data?: {
    order?: {
      order_id?: string;
      order_status?: string;
      order_amount?: number;
    };
    payment?: {
      cf_payment_id?: string | number;
      payment_status?: string;
      payment_amount?: number;
    };
  };
};

const PAYMENT_SUCCESS_TYPES = new Set([
  'PAYMENT_SUCCESS_WEBHOOK',
  'PAYMENT_SUCCESS_TDR_WEBHOOK',
]);

const PAYMENT_FAILED_TYPES = new Set([
  'PAYMENT_FAILED_WEBHOOK',
  'PAYMENT_USER_DROPPED_WEBHOOK',
]);

/**
 * Cashfree webhook endpoint (dashboard: https://bitnbolt.in/api/payment/webhook/cashfree)
 * Version: 2025-01-01
 */
export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get('x-webhook-signature') || '';
    const timestamp = req.headers.get('x-webhook-timestamp') || '';

    try {
      const valid = verifyCashfreeWebhookSignature(signature, rawBody, timestamp);
      if (!valid) {
        console.error('Cashfree webhook signature mismatch');
        return NextResponse.json({ message: 'Invalid webhook signature' }, { status: 400 });
      }
    } catch (verifyError) {
      console.error('Cashfree webhook signature verification failed:', verifyError);
      return NextResponse.json({ message: 'Invalid webhook signature' }, { status: 400 });
    }

    const payload = JSON.parse(rawBody) as CashfreeWebhookPayload;
    const eventType = payload.type || '';

    // Ack unrelated events (settlements, disputes, instruments, etc.) so Cashfree does not retry
    const isPaymentEvent =
      PAYMENT_SUCCESS_TYPES.has(eventType) ||
      PAYMENT_FAILED_TYPES.has(eventType) ||
      payload.data?.payment?.payment_status === 'SUCCESS' ||
      payload.data?.payment?.payment_status === 'FAILED' ||
      payload.data?.payment?.payment_status === 'USER_DROPPED';

    if (!isPaymentEvent) {
      return NextResponse.json({ success: true, ignored: true, type: eventType });
    }

    const orderId = payload.data?.order?.order_id;
    if (!orderId) {
      // Payment events should include order_id; ack to avoid useless retries
      return NextResponse.json({ success: true, ignored: true, reason: 'missing_order_id' });
    }

    await connectDB();

    // Career certificate fees are not shop orders. A failed attempt leaves the order open for retry.
    if (orderId.startsWith(CAREER_ORDER_PREFIX)) {
      const result = await settleCertificatePayment(orderId);
      if (result === 'pending' && PAYMENT_SUCCESS_TYPES.has(eventType)) {
        // Order lookup is behind the event: a non-2xx reply makes Cashfree send it again
        return NextResponse.json({ message: 'Order not settled yet' }, { status: 503 });
      }
      return NextResponse.json({ success: true, career: result });
    }

    if (orderId.startsWith(PRINT3D_ORDER_PREFIX)) {
      const result = await settlePrint3dPayment(orderId);
      if (result === 'pending' && PAYMENT_SUCCESS_TYPES.has(eventType)) {
        return NextResponse.json({ message: 'Order not settled yet' }, { status: 503 });
      }
      return NextResponse.json({ success: true, print3d: result });
    }

    if (orderId.startsWith(SIMULATOR_ORDER_PREFIX)) {
      const result = await settleSimulatorOrder(orderId);
      if (result === 'pending' && PAYMENT_SUCCESS_TYPES.has(eventType)) {
        return NextResponse.json({ message: 'Order not settled yet' }, { status: 503 });
      }
      return NextResponse.json({ success: true, simulator: result });
    }

    const order = await Order.findOne({ orderId });
    if (!order) {
      // Unknown/old order — ack so Cashfree stops retrying
      console.warn(`Cashfree webhook: order not found (${orderId})`);
      return NextResponse.json({ success: true, ignored: true, reason: 'order_not_found' });
    }

    const paymentStatus = payload.data?.payment?.payment_status;
    const isPaid =
      PAYMENT_SUCCESS_TYPES.has(eventType) ||
      paymentStatus === 'SUCCESS' ||
      payload.data?.order?.order_status === 'PAID';

    const isFailed =
      PAYMENT_FAILED_TYPES.has(eventType) ||
      paymentStatus === 'FAILED' ||
      paymentStatus === 'USER_DROPPED';

    if (isPaid) {
      if (order.paymentDetails.status !== 'paid') {
        const paymentId =
          payload.data?.payment?.cf_payment_id != null
            ? String(payload.data.payment.cf_payment_id)
            : undefined;

        order.paymentDetails.status = 'paid';
        order.paymentDetails.paidAt = new Date();
        if (paymentId) {
          order.paymentDetails.cashfreePaymentId = paymentId;
          order.paymentDetails.transactionId = paymentId;
        }
        order.paymentDetails.gatewayResponse = payload as unknown as Record<string, unknown>;

        let justConfirmed = false;
        if (order.status === 'pending') {
          order.status = 'confirmed';
          justConfirmed = true;
          order.statusHistory.push({
            status: 'confirmed',
            comment: 'Payment confirmed via Cashfree webhook',
            timestamp: new Date(),
          });
        }

        await order.save();

        const user = await User.findById(order.userId);
        if (user && Array.isArray(user.cart) && user.cart.length > 0) {
          user.cart = [];
          await user.save();
        }

        if (user?.email) {
          mailAsync(() =>
            emailCustomerPaymentUpdate({
              to: user.email,
              name: user.name,
              orderId,
              status: 'paid',
              totalAmount: order.orderSummary?.totalAmount,
            })
          );
        }

        if (justConfirmed) {
          mailAsync(async () => {
            const vendorIds = [
              ...new Set(order.items.map((item: { vendorId?: unknown }) => String(item.vendorId))),
            ];
            const vendors = await Vendor.find({ _id: { $in: vendorIds } }).select(
              'email seller_name shopName'
            );
            await Promise.all(
              vendors.map((vendor) => {
                if (!vendor.email) return Promise.resolve();
                const vendorItems = order.items.filter(
                  (item: { vendorId?: unknown }) => String(item.vendorId) === String(vendor._id)
                );
                const amount = vendorItems.reduce(
                  (sum: number, item: { finalPrice?: number; quantity?: number }) =>
                    sum + (item.finalPrice || 0) * (item.quantity || 0),
                  0
                );
                return emailVendorNewOrder({
                  to: vendor.email,
                  name: vendor.seller_name || vendor.shopName,
                  orderId,
                  itemCount: vendorItems.length,
                  amount,
                });
              })
            );
          });
        }

        notifyAsync({
          domain: 'payments',
          event: 'payment.success',
          title: 'Payment received',
          body: `Order ${orderId} · ₹${order.totalAmount ?? payload.data?.order?.order_amount ?? '?'} paid`,
          severity: 'info',
          meta: {
            orderId,
            paymentId: paymentId || null,
            amount: order.totalAmount,
          },
        });
        notifyAsync({
          domain: 'orders',
          event: 'order.confirmed',
          title: 'Order confirmed',
          body: `Order ${orderId} confirmed after online payment`,
          severity: 'info',
          meta: { orderId },
        });
      }

      return NextResponse.json({ success: true });
    }

    if (isFailed && order.paymentDetails.status === 'pending') {
      // Restore stock once on failed / user-dropped payment
      try {
        const { adjustProductStock } = await import('@/lib/product-variants');
        for (const item of order.items) {
          await adjustProductStock(Product, item, 'restore');
        }
      } catch (stockError) {
        console.error('Cashfree webhook: failed to restore stock:', stockError);
        reportSystemErrorAsync({
          event: 'webhook.cashfree.stock_restore',
          title: 'Stock restore failed after payment failure',
          body: stockError instanceof Error ? stockError.message : 'Unknown error',
          meta: { orderId },
        });
      }

      order.paymentDetails.status = 'failed';
      order.paymentDetails.gatewayResponse = payload as unknown as Record<string, unknown>;
      order.status = 'cancelled';
      order.statusHistory.push({
        status: 'cancelled',
        comment:
          paymentStatus === 'USER_DROPPED'
            ? 'Payment abandoned (user dropped) — stock restored'
            : 'Payment failed via Cashfree webhook — stock restored',
        timestamp: new Date(),
      });
      await order.save();

      const user = await User.findById(order.userId).select('email name');
      if (user?.email) {
        mailAsync(() =>
          emailCustomerPaymentUpdate({
            to: user.email,
            name: user.name,
            orderId,
            status: 'failed',
            totalAmount: order.orderSummary?.totalAmount,
          })
        );
      }

      notifyAsync({
        domain: 'payments',
        event: paymentStatus === 'USER_DROPPED' ? 'payment.dropped' : 'payment.failed',
        title: paymentStatus === 'USER_DROPPED' ? 'Payment abandoned' : 'Payment failed',
        body: `Order ${orderId} · ${paymentStatus || 'FAILED'}`,
        severity: 'warning',
        meta: { orderId, paymentStatus },
      });
    }

    return NextResponse.json({ success: true, handled: true });
  } catch (error) {
    console.error('Cashfree webhook error:', error);
    reportSystemErrorAsync({
      event: 'webhook.cashfree',
      title: 'Cashfree webhook processing failed',
      body: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ message: 'Webhook processing failed' }, { status: 500 });
  }
}
