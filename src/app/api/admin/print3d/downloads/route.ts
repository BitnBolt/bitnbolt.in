import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManagePrint3d } from '@/lib/print3d-auth';
import PrintDownload from '@/models/PrintDownload';

export async function GET(request: NextRequest) {
  await connectDB();
  const token = extractAdminToken(request);
  const decoded = token ? verifyAdminToken(token) : null;
  if (!decoded) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!canManagePrint3d(decoded)) return NextResponse.json({ success: false, message: 'Missing print permission' }, { status: 403 });
  const downloads = await PrintDownload.find({ status: 'paid' }).sort({ paidAt: -1 }).limit(200).select('-fileData').lean();
  return NextResponse.json({
    success: true,
    data: {
      downloads: downloads.map((item) => ({
        id: String(item._id),
        email: item.email,
        title: item.title,
        tool: item.tool,
        fileName: item.fileNameStored || item.fileName,
        material: item.material,
        weightG: item.weightG,
        amount: item.amount,
        paidAt: item.paidAt,
      })),
    },
  });
}
