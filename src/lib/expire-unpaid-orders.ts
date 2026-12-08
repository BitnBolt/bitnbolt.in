import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Product from '@/models/Products';
import { restoreOrderStock } from '@/lib/admin-rbac';

const DEFAULT_MAX_AGE_MINUTES = 45;

/**
 * Cancel abandoned online checkouts that never paid and restore stock.
 * Safe to call frequently (idempotent for already-handled orders).
 */
export async function expireUnpaidOnlineOrders(
  maxAgeMinutes = DEFAULT_MAX_AGE_MINUTES,
  limit = 100
): Promise<{ expired: number }> {
  await connectDB();
  const cutoff = new Date(Date.now() - maxAgeMinutes * 60 * 1000);

  const orders = await Order.find({
    status: 'pending',
    'paymentDetails.method': 'online',
    'paymentDetails.status': 'pending',
    createdAt: { $lt: cutoff },
  })
    .sort({ createdAt: 1 })
    .limit(limit);

  let expired = 0;
  for (const order of orders) {
    try {
      await restoreOrderStock(order.items, Product);
      order.status = 'cancelled';
      order.paymentDetails.status = 'failed';
      order.statusHistory.push({
        status: 'cancelled',
        comment: `Auto-cancelled: unpaid online checkout expired after ${maxAgeMinutes}m`,
        timestamp: new Date(),
      });
      await order.save();
      expired += 1;
    } catch (error) {
      console.error(`Failed to expire unpaid order ${order.orderId}:`, error);
    }
  }

  return { expired };
}
