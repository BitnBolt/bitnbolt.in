import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManagePrint3d } from '@/lib/print3d-auth';
import PrintOrder from '@/models/PrintOrder';

const STATUSES = ['paid', 'printing', 'shipped', 'completed', 'cancelled'];

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  await connectDB();
  const token = extractAdminToken(request);
  const decoded = token ? verifyAdminToken(token) : null;
  if (!decoded) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!canManagePrint3d(decoded)) return NextResponse.json({ success: false, message: 'Missing print permission' }, { status: 403 });
  const { id } = await context.params;
  if (request.nextUrl.searchParams.get('file') === '1') {
    const order = await PrintOrder.findById(id);
    if (!order?.fileData) return NextResponse.json({ success: false, message: 'No file' }, { status: 404 });
    return new NextResponse(order.fileData, {
      headers: {
        'Content-Type': order.fileType || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${(order.fileName || 'print-file').replace(/"/g, '')}"`,
      },
    });
  }
  const order = await PrintOrder.findById(id).select('-fileData').lean<{ _id: unknown } & Record<string, unknown>>();
  if (!order) return NextResponse.json({ success: false, message: 'Order not found' }, { status: 404 });
  return NextResponse.json({ success: true, data: { ...order, id: String(order._id) } });
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  await connectDB();
  const token = extractAdminToken(request);
  const decoded = token ? verifyAdminToken(token) : null;
  if (!decoded) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!canManagePrint3d(decoded)) return NextResponse.json({ success: false, message: 'Missing print permission' }, { status: 403 });
  const { id } = await context.params;
  const body = await request.json();
  if (!STATUSES.includes(body.status)) return NextResponse.json({ success: false, message: 'Invalid status' }, { status: 400 });
  const order = await PrintOrder.findByIdAndUpdate(id, { status: body.status }, { new: true }).select('-fileData');
  if (!order) return NextResponse.json({ success: false, message: 'Order not found' }, { status: 404 });
  return NextResponse.json({ success: true, data: { id: String(order._id), status: order.status } });
}
