import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { requirePrintUser } from '@/lib/print3d-auth';
import { startDownloadPayment } from '@/lib/print3d-pay';
import PrintDownload from '@/models/PrintDownload';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  await connectDB();
  const user = await requirePrintUser(request);
  if (!user) return NextResponse.json({ success: false, message: 'Please login with BitnBolt.' }, { status: 401 });
  const { id } = await context.params;
  const download = await PrintDownload.findOne({ _id: id, userId: user._id });
  if (!download) return NextResponse.json({ success: false, message: 'Download not found.' }, { status: 404 });
  const data = await startDownloadPayment(download, user);
  return NextResponse.json({ success: true, data });
}
