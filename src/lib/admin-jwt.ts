import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { getJwtSecret } from '@/lib/jwt-secret';
import { ADMIN_TOKEN_COOKIE } from '@/lib/auth-cookies';

const JWT_EXPIRES_IN = '7d'; // 7 days

export interface AdminTokenPayload {
  adminId: string;
  email: string;
  admin_name: string;
  role: string;
  permissions: string[];
  isActive: boolean;
}

export function generateAdminToken(payload: AdminTokenPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: JWT_EXPIRES_IN });
}

export function verifyAdminToken(token: string): AdminTokenPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as AdminTokenPayload;
    return decoded;
  } catch (error) {
    console.error('JWT verification failed:', error);
    return null;
  }
}

export function extractTokenFromHeader(authHeader: string | null): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.substring(7);
}

/** Prefer Authorization Bearer, fall back to httpOnly cookie. */
export function extractAdminToken(request: NextRequest): string | null {
  return (
    extractTokenFromHeader(request.headers.get('authorization')) ||
    request.cookies.get(ADMIN_TOKEN_COOKIE)?.value ||
    null
  );
}
