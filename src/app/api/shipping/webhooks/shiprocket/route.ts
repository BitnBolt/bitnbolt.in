import { NextRequest } from 'next/server';
import { handleShiprocketWebhook } from '@/lib/shipping/shiprocket-webhook';

/**
 * Legacy alias — prefer /api/shipping/webhooks/carrier-tracking
 * (Shiprocket panel may reject URLs containing "shiprocket").
 */
export async function POST(req: NextRequest) {
  return handleShiprocketWebhook(req);
}
