import { NextResponse } from 'next/server';
import { ADMIN_TOKEN_COOKIE, clearAuthCookie } from '@/lib/auth-cookies';

export async function POST() {
  const response = NextResponse.json({ success: true, message: 'Logged out' });
  clearAuthCookie(response, ADMIN_TOKEN_COOKIE);
  return response;
}
