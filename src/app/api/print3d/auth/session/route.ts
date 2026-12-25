import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { requirePrintUser } from '@/lib/print3d-auth';

export async function GET(request: NextRequest) {
  await connectDB();
  const user = await requirePrintUser(request);
  if (!user) return NextResponse.json({ success: true, data: null });
  return NextResponse.json({
    success: true,
    data: { id: String(user._id), email: user.email, name: user.name || '', phone: user.phoneNumber || '' },
  });
}
