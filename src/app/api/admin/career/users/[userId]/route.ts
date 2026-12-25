import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import CareerProfile, { ICareerProfile } from '@/models/CareerProfile';
import CareerApplication from '@/models/CareerApplication';
import User, { IUser } from '@/models/User';
import { Types } from 'mongoose';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageCareers } from '@/lib/career-admin';
import { publicCareerUser } from '@/lib/career-auth';

export async function GET(request: NextRequest, context: { params: Promise<{ userId: string }> }) {
  await connectDB();
  const token = extractAdminToken(request);
  const decoded = token ? verifyAdminToken(token) : null;
  if (!decoded) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!canManageCareers(decoded)) {
    return NextResponse.json({ success: false, message: 'Missing manage_careers permission' }, { status: 403 });
  }
  const { userId } = await context.params;
  if (!Types.ObjectId.isValid(userId)) {
    return NextResponse.json({ success: false, message: 'Career user not found' }, { status: 404 });
  }
  const profile = await CareerProfile.findOne({ userId }).lean<ICareerProfile | null>();
  const user = await User.findById(userId).lean<IUser | null>();
  if (!profile || !user) return NextResponse.json({ success: false, message: 'Career user not found' }, { status: 404 });
  const applications = await CareerApplication.find({ email: user.email.toLowerCase() })
    .sort({ createdAt: -1 })
    .select('jobTitle status createdAt phone college')
    .lean();
  return NextResponse.json({
    success: true,
    data: {
      ...publicCareerUser(user, profile),
      lastSeenAt: profile.lastSeenAt,
      createdAt: profile.createdAt,
      applications: applications.map((item) => ({
        id: String(item._id),
        jobTitle: item.jobTitle,
        status: item.status,
        submittedAt: item.createdAt,
        phone: item.phone,
        college: item.college || '',
      })),
    },
  });
}
