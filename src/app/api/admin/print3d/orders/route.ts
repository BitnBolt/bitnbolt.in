import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManagePrint3d } from '@/lib/print3d-auth';
import PrintOrder from '@/models/PrintOrder';

export async function GET(request: NextRequest) {
  await connectDB();
  const token = extractAdminToken(request);
  const decoded = token ? verifyAdminToken(token) : null;
  if (!decoded) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!canManagePrint3d(decoded)) return NextResponse.json({ success: false, message: 'Missing print permission' }, { status: 403 });
  const orders = await PrintOrder.find({}).sort({ createdAt: -1 }).limit(200).select('-fileData').lean();
  return NextResponse.json({
    success: true,
    data: {
      orders: orders.map((order) => ({
        id: String(order._id),
        title: order.title,
        name: order.name,
        email: order.email,
        material: order.material,
        weightG: order.weightG,
        quantity: order.quantity,
        amount: order.amount,
        status: order.status,
        fileName: order.fileName || '',
        createdAt: order.createdAt,
      })),
    },
  });
}
