import { NextResponse } from 'next/server';

export const ADMIN_TOKEN_COOKIE = 'bnb_admin_token';
export const VENDOR_TOKEN_COOKIE = 'bnb_vendor_token';

const SEVEN_DAYS = 60 * 60 * 24 * 7;

/** Cookie flags for cross-subdomain SPA → API auth (admin/vendor → bitnbolt.in). */
export function authCookieOptions(maxAge = SEVEN_DAYS) {
  const secure =
    process.env.NODE_ENV === 'production' ||
    process.env.AUTH_COOKIE_SECURE === 'true';

  return {
    httpOnly: true,
    secure,
    // bitnbolt.in subdomains are same-site; Lax is enough and safer than None.
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  };
}

export function setAuthCookie(
  response: NextResponse,
  name: typeof ADMIN_TOKEN_COOKIE | typeof VENDOR_TOKEN_COOKIE,
  token: string
) {
  response.cookies.set(name, token, authCookieOptions());
  return response;
}

export function clearAuthCookie(
  response: NextResponse,
  name: typeof ADMIN_TOKEN_COOKIE | typeof VENDOR_TOKEN_COOKIE
) {
  response.cookies.set(name, '', { ...authCookieOptions(0), maxAge: 0 });
  return response;
}
