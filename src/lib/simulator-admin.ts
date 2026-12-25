import { NextRequest, NextResponse } from 'next/server';
import Admin from '@/models/Admin';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { connectDB } from '@/lib/db';
import {
  canManagePayments,
  canManageSettings,
  canManageUsers,
} from '@/lib/admin-rbac';

export async function requireSimulatorAdmin(
  request: NextRequest,
  kind: 'view' | 'customers' | 'prices'
) {
  const token = extractAdminToken(request);
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const decoded = verifyAdminToken(token);
  if (!decoded) {
    return { error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }) };
  }

  const allowed =
    kind === 'prices'
      ? canManageSettings(decoded) || canManagePayments(decoded)
      : kind === 'customers'
        ? canManageUsers(decoded)
        : canManageUsers(decoded) || canManagePayments(decoded) || canManageSettings(decoded);

  if (!allowed) {
    return { error: NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 }) };
  }

  await connectDB();
  const admin = await Admin.findById(decoded.adminId);
  if (!admin || !admin.isActive) {
    return { error: NextResponse.json({ success: false, message: 'Admin not found' }, { status: 404 }) };
  }
  return { decoded, admin };
}
