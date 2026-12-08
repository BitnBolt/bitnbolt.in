import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { getJwtSecret } from '@/lib/jwt-secret';
import { VENDOR_TOKEN_COOKIE } from '@/lib/auth-cookies';

const JWT_EXPIRES_IN = '7d'; // 7 days

export interface VendorTokenPayload {
  vendorId: string;
  email: string;
  seller_name: string;
  phone: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  approved: boolean;
}

export function generateVendorToken(payload: VendorTokenPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: JWT_EXPIRES_IN });
}

export function verifyVendorToken(token: string): VendorTokenPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as VendorTokenPayload;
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
export function extractVendorToken(request: NextRequest): string | null {
  return (
    extractTokenFromHeader(request.headers.get('authorization')) ||
    request.cookies.get(VENDOR_TOKEN_COOKIE)?.value ||
    null
  );
}
