import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import CareerPayment from '@/models/CareerPayment';
import {
  findApplicationByToken,
  publicCertificateView,
  settleCertificatePayment,
} from '@/lib/career-payments';

/** Re-check the latest checkout with Cashfree after the applicant returns. */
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

    if (!app.certificateFeePaidAt || !app.certificate?.number) {
      const latest = await CareerPayment.findOne({
        applicationId: app._id,
        kind: 'certificate_fee',
      }).sort({ createdAt: -1 });
      if (latest?.cashfreeOrderId) await settleCertificatePayment(latest.cashfreeOrderId);
    }

    const fresh = await findApplicationByToken(body.token);
    return NextResponse.json({ success: true, data: publicCertificateView(fresh || app) });
  } catch (error) {
    console.error('POST /api/career/certificate/verify error:', error);
    return NextResponse.json(
      { success: false, message: 'Could not check the payment. Please refresh in a minute.' },
      { status: 500 }
    );
  }
}
