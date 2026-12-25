import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import CareerProfile from '@/models/CareerProfile';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageCareers } from '@/lib/career-admin';

export async function GET(request: NextRequest) {
  await connectDB();
  const token = extractAdminToken(request);
  const decoded = token ? verifyAdminToken(token) : null;
  if (!decoded) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!canManageCareers(decoded)) {
    return NextResponse.json({ success: false, message: 'Missing manage_careers permission' }, { status: 403 });
  }
  const search = request.nextUrl.searchParams.get('search')?.trim() || '';
  const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const filter = safe
    ? {
        $or: [
          { email: { $regex: safe, $options: 'i' } },
          { firstName: { $regex: safe, $options: 'i' } },
          { lastName: { $regex: safe, $options: 'i' } },
          { headline: { $regex: safe, $options: 'i' } },
        ],
      }
    : {};
  const users = await CareerProfile.find(filter).sort({ lastSeenAt: -1 }).limit(200).lean();
  return NextResponse.json({
    success: true,
    data: {
      users: users.map((user) => ({
        userId: String(user.userId),
        name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email,
        email: user.email,
        headline: user.headline || '',
        location: user.location || '',
        profileComplete: Boolean(user.profileComplete),
        projectCount: Array.isArray(user.projects) ? user.projects.length : 0,
        lastSeenAt: user.lastSeenAt,
      })),
    },
  });
}
