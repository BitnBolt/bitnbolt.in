import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import CareerApplication from '@/models/CareerApplication';
import { requireCareerUser } from '@/lib/career-auth';

export async function GET(request: NextRequest) {
  await connectDB();
  const session = await requireCareerUser(request);
  if (!session) return NextResponse.json({ success: false, message: 'Please sign in.' }, { status: 401 });
  const items = await CareerApplication.find({ email: session.user.email.toLowerCase() })
    .sort({ createdAt: -1 })
    .select('jobTitle status createdAt compensationType')
    .lean();
  return NextResponse.json({
    success: true,
    data: items.map((item) => ({
      id: String(item._id),
      jobTitle: item.jobTitle,
      status: item.status,
      submittedAt: item.createdAt,
    })),
  });
}
