import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { requirePrintUser } from '@/lib/print3d-auth';
import { quoteDownload } from '@/lib/print3d-pricing';
import PrintDownload from '@/models/PrintDownload';

export async function GET(request: NextRequest) {
  await connectDB();
  const user = await requirePrintUser(request);
  if (!user) return NextResponse.json({ success: false, message: 'Please login with BitnBolt.' }, { status: 401 });
  const items = await PrintDownload.find({ userId: user._id, status: 'paid' }).sort({ paidAt: -1 }).limit(50).select('-fileData').lean();
  return NextResponse.json({
    success: true,
    data: items.map((item) => ({
      id: String(item._id),
      title: item.title,
      fileName: item.fileNameStored || item.fileName,
      amount: item.amount,
      paidAt: item.paidAt,
      hasFile: Boolean(item.fileNameStored),
    })),
  });
}

export async function POST(request: NextRequest) {
  await connectDB();
  const user = await requirePrintUser(request);
  if (!user) return NextResponse.json({ success: false, message: 'Please login with BitnBolt.' }, { status: 401 });
  const body = await request.json();
  const designKey = String(body.designKey || '').slice(0, 180);
  if (!designKey) return NextResponse.json({ success: false, message: 'Design is required.' }, { status: 400 });
  const quote = quoteDownload(Number(body.weightG) || 0, body.material);
  const existing = await PrintDownload.findOne({ userId: user._id, designKey, status: 'paid' });
  if (existing) {
    return NextResponse.json({ success: true, data: { id: String(existing._id), alreadyPaid: true, quote } });
  }
  const pending = await PrintDownload.findOne({ userId: user._id, designKey, status: 'payment_pending' }).sort({ createdAt: -1 });
  if (pending) {
    pending.amount = quote.totalInr;
    pending.weightG = quote.weightG;
    pending.material = quote.material;
    await pending.save();
    return NextResponse.json({ success: true, data: { id: String(pending._id), alreadyPaid: false, quote } });
  }
  const download = await PrintDownload.create({
    userId: user._id,
    email: user.email,
    designKey,
    title: String(body.title || 'Print design').slice(0, 120),
    tool: String(body.tool || '').slice(0, 80),
    fileName: String(body.fileName || '').slice(0, 180),
    material: quote.material,
    weightG: quote.weightG,
    amount: quote.totalInr,
    status: 'payment_pending',
  });
  return NextResponse.json({ success: true, data: { id: String(download._id), alreadyPaid: false, quote } });
}
