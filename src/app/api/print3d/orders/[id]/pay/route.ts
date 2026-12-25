import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { requirePrintUser } from '@/lib/print3d-auth';
import { startPrintOrderPayment } from '@/lib/print3d-pay';
import PrintOrder from '@/models/PrintOrder';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  await connectDB();
  const user = await requirePrintUser(request);
  if (!user) return NextResponse.json({ success: false, message: 'Please login with BitnBolt.' }, { status: 401 });
  const { id } = await context.params;
  const order = await PrintOrder.findOne({ _id: id, userId: user._id });
  if (!order) return NextResponse.json({ success: false, message: 'Order not found.' }, { status: 404 });
  const data = await startPrintOrderPayment(order);
  return NextResponse.json({ success: true, data });
}
