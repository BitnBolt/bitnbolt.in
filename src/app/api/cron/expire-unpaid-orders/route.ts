import { NextRequest, NextResponse } from 'next/server';
import { expireUnpaidOnlineOrders } from '@/lib/expire-unpaid-orders';

/**
 * Optional cron/manual sweep for abandoned online checkouts.
 * Secure with CRON_SECRET header: Authorization: Bearer <CRON_SECRET>
 */
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = request.headers.get('authorization');
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }
  }

  try {
    const result = await expireUnpaidOnlineOrders();
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error('Cron expire unpaid orders failed:', error);
    return NextResponse.json({ success: false, message: 'Failed' }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  return POST(request);
}