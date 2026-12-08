import { NextRequest, NextResponse } from 'next/server';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageNotifications } from '@/lib/admin-rbac';

export { canManageNotifications };

export async function requireNotificationsAdmin(request: NextRequest) {
  const token = extractTokenFromHeader(request.headers.get('authorization'));
  if (!token) {
    return {
      error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }),
    };
  }
  const decoded = verifyAdminToken(token);
  if (!decoded) {
    return {
      error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }),
    };
  }
  if (!canManageNotifications(decoded)) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Missing manage_notifications permission' },
        { status: 403 }
      ),
    };
  }
  return { decoded };
}

export function maskBotToken(token: string): string {
  if (!token || token.length < 12) return '••••••••';
  return `${token.slice(0, 6)}…${token.slice(-4)}`;
}
