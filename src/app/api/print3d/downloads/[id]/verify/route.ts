import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { requirePrintUser } from '@/lib/print3d-auth';
import { settlePrint3dPayment } from '@/lib/print3d-pay';
import PrintDownload from '@/models/PrintDownload';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  await connectDB();
  const user = await requirePrintUser(request);
  if (!user) return NextResponse.json({ success: false, message: 'Please login with BitnBolt.' }, { status: 401 });
  const { id } = await context.params;
  const download = await PrintDownload.findOne({ _id: id, userId: user._id });
  if (!download?.cashfreeOrderId) return NextResponse.json({ success: false, message: 'Payment not started.' }, { status: 400 });
  const result = await settlePrint3dPayment(download.cashfreeOrderId);
  return NextResponse.json({ success: result === 'paid', data: { paid: result === 'paid' } });
}
