import jwt from 'jsonwebtoken';
import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { getJwtSecret } from '@/lib/jwt-secret';
import User from '@/models/User';

export const PRINT_TOKEN_COOKIE = 'bnb_print3d_token';

export function printCookieOptions(host = '', maxAge = 60 * 60 * 24 * 30) {
  const shared = host.endsWith('bitnbolt.in');
  return {
    httpOnly: true,
    secure: shared || process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
    ...(shared ? { domain: '.bitnbolt.in' } : {}),
  };
}

export function setPrintCookie(response: NextResponse, userId: string, email: string, host = '') {
  const token = jwt.sign({ id: userId, email, scope: 'print3d' }, getJwtSecret(), { expiresIn: '30d' });
  response.cookies.set(PRINT_TOKEN_COOKIE, token, printCookieOptions(host));
  return response;
}

export function requestHost(request: NextRequest) {
  return request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
}

export async function requirePrintUser(request?: NextRequest) {
  const session = await getServerSession(authOptions);
  if (session?.user?.email) {
    const user = session.user.id
      ? await User.findById(session.user.id)
      : await User.findOne({ email: session.user.email.toLowerCase() });
    if (user) return user;
  }
  const token = request?.cookies.get(PRINT_TOKEN_COOKIE)?.value;
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as { id?: string; scope?: string };
    if (decoded.scope !== 'print3d' || !decoded.id) return null;
    return User.findById(decoded.id);
  } catch {
    return null;
  }
}

export function safePrintNext(next: string | null) {
  if (!next) return 'https://print3d.bitnbolt.in/';
  try {
    const url = new URL(next);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol === 'https:' && url.hostname === 'print3d.bitnbolt.in') return url.toString();
    if (local && url.protocol === 'http:') return url.toString();
  } catch {
    return 'https://print3d.bitnbolt.in/';
  }
  return 'https://print3d.bitnbolt.in/';
}

export function canManagePrint3d(decoded: { role?: string; permissions?: string[] } | null) {
  if (!decoded) return false;
  if (decoded.role === 'super_admin') return true;
  return Boolean(decoded.permissions?.includes('manage_print3d') || decoded.permissions?.includes('manage_orders'));
}
