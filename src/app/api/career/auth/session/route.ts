import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { publicCareerUser, requireCareerUser } from '@/lib/career-auth';

export async function GET(request: NextRequest) {
  await connectDB();
  const session = await requireCareerUser(request);
  if (!session) return NextResponse.json({ success: true, data: null });
  return NextResponse.json({ success: true, data: publicCareerUser(session.user, session.profile.toObject()) });
}
