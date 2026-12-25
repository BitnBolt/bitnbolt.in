import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { requirePrintUser } from '@/lib/print3d-auth';
import { quotePrint } from '@/lib/print3d-pricing';
import PrintOrder from '@/models/PrintOrder';

const MAX_BYTES = 12 * 1024 * 1024;

export async function GET(request: NextRequest) {
  await connectDB();
  const user = await requirePrintUser(request);
  if (!user) return NextResponse.json({ success: false, message: 'Please login with BitnBolt.' }, { status: 401 });
  const orders = await PrintOrder.find({ userId: user._id }).sort({ createdAt: -1 }).limit(50).select('-fileData').lean();
  return NextResponse.json({
    success: true,
    data: orders.map((order) => ({
      id: String(order._id),
      title: order.title,
      status: order.status,
      amount: order.amount,
      material: order.material,
      createdAt: order.createdAt,
    })),
  });
}

export async function POST(request: NextRequest) {
  await connectDB();
  const user = await requirePrintUser(request);
  if (!user) return NextResponse.json({ success: false, message: 'Please login with BitnBolt.' }, { status: 401 });
  const form = await request.formData();
  const weightG = Number(form.get('weightG') || 0);
  const quote = quotePrint({
    weightG,
    material: String(form.get('material') || ''),
    quantity: Number(form.get('quantity') || 1),
    rush: String(form.get('rush') || '') === 'true',
  });
  if (!quote) return NextResponse.json({ success: false, message: 'Enter the filament weight so the price can be calculated.' }, { status: 400 });
  const name = String(form.get('name') || '').trim();
  const phone = String(form.get('phone') || '').trim();
  const address = String(form.get('address') || '').trim();
  const city = String(form.get('city') || '').trim();
  const pincode = String(form.get('pincode') || '').trim();
  if (!name || !phone || !address || !city || !pincode) {
    return NextResponse.json({ success: false, message: 'Name, phone, address, city, and PIN are required.' }, { status: 400 });
  }
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ success: false, message: 'Attach the file we should print.' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) return NextResponse.json({ success: false, message: 'File is larger than 12 MB.' }, { status: 400 });

  const order = await PrintOrder.create({
    userId: user._id,
    email: user.email,
    name,
    phone,
    address,
    city,
    pincode,
    title: String(form.get('title') || 'Print order').slice(0, 120),
    tool: String(form.get('tool') || '').slice(0, 80),
    material: quote.material,
    color: String(form.get('color') || '').slice(0, 80),
    quality: String(form.get('quality') || 'standard').slice(0, 40),
    quantity: quote.quantity,
    weightG: quote.weightGEach,
    rush: String(form.get('rush') || '') === 'true',
    notes: String(form.get('notes') || '').slice(0, 2000),
    amount: quote.totalInr,
    quote,
    status: 'payment_pending',
    fileName: file.name.slice(0, 180),
    fileType: file.type || 'application/octet-stream',
    fileData: Buffer.from(await file.arrayBuffer()),
  });
  return NextResponse.json({ success: true, data: { id: String(order._id), quote } });
}
