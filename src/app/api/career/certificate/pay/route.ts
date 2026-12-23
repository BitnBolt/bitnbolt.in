import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import {
  CareerPaymentError,
  findApplicationByToken,
  startCertificatePayment,
} from '@/lib/career-payments';
import { reportSystemErrorAsync } from '@/lib/telegram-notify';

/** Start the certificate fee checkout. The amount always comes from the application. */
export async function POST(request: NextRequest) {
  try {
    await connectDB();
    const body = await request.json().catch(() => ({}));
    const app = await findApplicationByToken(body?.token);
    if (!app) {
      return NextResponse.json(
        { success: false, message: 'This link is not valid' },
        { status: 404 }
      );
    }
    const data = await startCertificatePayment(app);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof CareerPaymentError) {
      return NextResponse.json(
        { success: false, message: error.message },
        { status: error.status }
      );
    }
    console.error('POST /api/career/certificate/pay error:', error);
    reportSystemErrorAsync({
      event: 'api.career.certificate.pay',
      title: 'Certificate fee checkout failed',
      body: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(
      { success: false, message: 'Could not start the payment. Please try again.' },
      { status: 500 }
    );
  }
}
