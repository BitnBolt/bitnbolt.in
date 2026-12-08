import { NextRequest } from 'next/server';
import { handleShiprocketWebhook } from '@/lib/shipping/shiprocket-webhook';

/**
 * Preferred Shiprocket webhook URL (panel-safe; no forbidden keywords):
 * POST https://bitnbolt.in/api/shipping/webhooks/carrier-tracking
 * Optional: ?token=SHIPROCKET_WEBHOOK_SECRET  or  x-api-key header
 */
export async function POST(req: NextRequest) {
  return handleShiprocketWebhook(req);
}
