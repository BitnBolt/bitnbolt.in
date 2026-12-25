import jwt from 'jsonwebtoken';
import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { getJwtSecret } from '@/lib/jwt-secret';
import CareerProfile from '@/models/CareerProfile';
import User from '@/models/User';

export const CAREER_TOKEN_COOKIE = 'bnb_career_token';
const THIRTY_DAYS = 60 * 60 * 24 * 30;

export function careerCookieOptions(maxAge = THIRTY_DAYS, host = '') {
  const production = process.env.NODE_ENV === 'production';
  const shared = host.endsWith('bitnbolt.in');
  return {
    httpOnly: true,
    secure: production || shared || process.env.AUTH_COOKIE_SECURE === 'true',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
    ...(shared ? { domain: '.bitnbolt.in' } : {}),
  };
}

export function signCareerToken(userId: string, email: string) {
  return jwt.sign({ id: userId, email, scope: 'career' }, getJwtSecret(), { expiresIn: '30d' });
}

export function readCareerToken(request: NextRequest) {
  const token = request.cookies.get(CAREER_TOKEN_COOKIE)?.value;
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as { id?: string; email?: string; scope?: string };
    if (decoded.scope !== 'career' || !decoded.id) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function setCareerCookie(response: NextResponse, token: string, host = '') {
  response.cookies.set(CAREER_TOKEN_COOKIE, token, careerCookieOptions(THIRTY_DAYS, host));
  return response;
}

export function clearCareerCookie(response: NextResponse, host = '') {
  response.cookies.set(CAREER_TOKEN_COOKIE, '', { ...careerCookieOptions(0, host), maxAge: 0 });
  const shared = host.endsWith('bitnbolt.in');
  for (const name of ['next-auth.session-token', '__Secure-next-auth.session-token']) {
    response.cookies.set(name, '', {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: name.startsWith('__Secure') || shared,
      maxAge: 0,
      ...(shared ? { domain: '.bitnbolt.in' } : {}),
    });
  }
  return response;
}

export function requestHost(request: NextRequest) {
  return request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
}

export function profileComplete(profile: {
  firstName?: string;
  lastName?: string;
  phone?: string;
  location?: string;
  headline?: string;
}) {
  return Boolean(
    profile.firstName?.trim() &&
      profile.lastName?.trim() &&
      profile.phone?.trim() &&
      profile.location?.trim() &&
      profile.headline?.trim()
  );
}

export async function ensureCareerProfile(user: { _id: unknown; email: string; name?: string; phoneNumber?: string | null }) {
  const email = user.email.toLowerCase();
  let profile = await CareerProfile.findOne({ userId: user._id });
  if (!profile) {
    const [firstName, ...rest] = String(user.name || '').trim().split(/\s+/);
    profile = await CareerProfile.create({
      userId: user._id,
      email,
      firstName: firstName || '',
      lastName: rest.join(' '),
      phone: user.phoneNumber || '',
      lastSeenAt: new Date(),
    });
  } else {
    profile.lastSeenAt = new Date();
    profile.email = email;
    await profile.save();
  }
  return profile;
}

export async function requireCareerUser(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (session?.user?.email) {
    const user = session.user.id
      ? await User.findById(session.user.id)
      : await User.findOne({ email: session.user.email.toLowerCase() });
    if (user) {
      const profile = await ensureCareerProfile(user);
      return { user, profile };
    }
  }

  const token = readCareerToken(request);
  if (!token?.id) return null;
  const user = await User.findById(token.id);
  if (!user) return null;
  const profile = await ensureCareerProfile(user);
  return { user, profile };
}

export function publicCareerUser(
  user: { _id: unknown; email: string; name?: string },
  profile: { profileComplete?: boolean } & Record<string, any>
) {
  return {
    id: String(user._id),
    email: user.email,
    name: user.name || '',
    profileComplete: Boolean(profile.profileComplete),
    profile: {
      firstName: profile.firstName || '',
      lastName: profile.lastName || '',
      phone: profile.phone || '',
      location: profile.location || '',
      headline: profile.headline || '',
      bio: profile.bio || '',
      linkedin: profile.linkedin || '',
      github: profile.github || '',
      portfolio: profile.portfolio || '',
      website: profile.website || '',
      skills: Array.isArray(profile.skills) ? profile.skills : [],
      education: profile.education || [],
      experience: profile.experience || [],
      projects: profile.projects || [],
      certifications: profile.certifications || [],
      languages: profile.languages || '',
      achievements: profile.achievements || '',
      availability: profile.availability || '',
      preferredRoles: profile.preferredRoles || '',
      resumeUrl: profile.resumeUrl || '',
      resumeFileName: profile.resumeFileName || '',
    },
  };
}

export function safeCareerNext(next: string | null) {
  if (!next) return 'https://career.bitnbolt.in/profile';
  try {
    const url = new URL(next);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol === 'https:' && (url.hostname === 'career.bitnbolt.in' || url.hostname.endsWith('.career.bitnbolt.in'))) return url.toString();
    if (local && url.protocol === 'http:') return url.toString();
  } catch {
    return 'https://career.bitnbolt.in/profile';
  }
  return 'https://career.bitnbolt.in/profile';
}
