import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { profileComplete, publicCareerUser, requireCareerUser } from '@/lib/career-auth';

const TEXT_FIELDS = [
  'firstName', 'lastName', 'phone', 'location', 'headline', 'bio', 'linkedin', 'github', 'portfolio',
  'website', 'languages', 'achievements', 'availability', 'preferredRoles', 'resumeUrl', 'resumeFileName',
] as const;

function cleanList(value: unknown, keys: string[]) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).map((item) => {
    const row = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    return Object.fromEntries(keys.map((key) => [key, String(row[key] || '').trim().slice(0, 2000)]));
  });
}

export async function GET(request: NextRequest) {
  await connectDB();
  const session = await requireCareerUser(request);
  if (!session) return NextResponse.json({ success: false, message: 'Please sign in.' }, { status: 401 });
  return NextResponse.json({ success: true, data: publicCareerUser(session.user, session.profile.toObject()) });
}

export async function PUT(request: NextRequest) {
  await connectDB();
  const session = await requireCareerUser(request);
  if (!session) return NextResponse.json({ success: false, message: 'Please sign in.' }, { status: 401 });
  const body = await request.json();
  for (const field of TEXT_FIELDS) {
    if (field in body) session.profile[field] = String(body[field] || '').trim().slice(0, 4000);
  }
  if ('skills' in body) {
    const skills = Array.isArray(body.skills) ? body.skills : String(body.skills || '').split(',');
    session.profile.skills = skills.map((skill: unknown) => String(skill).trim()).filter(Boolean).slice(0, 40);
  }
  if ('education' in body) session.profile.education = cleanList(body.education, ['school', 'degree', 'field', 'start', 'end', 'details']);
  if ('experience' in body) session.profile.experience = cleanList(body.experience, ['organization', 'role', 'start', 'end', 'details']);
  if ('projects' in body) session.profile.projects = cleanList(body.projects, ['name', 'role', 'url', 'tech', 'description']);
  if ('certifications' in body) session.profile.certifications = cleanList(body.certifications, ['name', 'issuer', 'year', 'url']);
  session.profile.profileComplete = profileComplete(session.profile);
  await session.profile.save();
  if (session.profile.firstName || session.profile.lastName) {
    session.user.name = `${session.profile.firstName} ${session.profile.lastName}`.trim();
    await session.user.save();
  }
  return NextResponse.json({ success: true, data: publicCareerUser(session.user, session.profile.toObject()) });
}
