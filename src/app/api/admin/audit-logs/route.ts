import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import AdminAuditLog from '@/models/AdminAuditLog';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageAdmins, canManageSettings } from '@/lib/admin-rbac';

async function requireAuditViewer(request: NextRequest) {
  const token = extractTokenFromHeader(request.headers.get('authorization'));
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const payload = verifyAdminToken(token);
  if (!payload) {
    return { error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }) };
  }
  if (!canManageAdmins(payload) && !canManageSettings(payload)) {
    return {
      error: NextResponse.json(
        {
          success: false,
          message: 'Forbidden: manage_admins or manage_settings required',
        },
        { status: 403 }
      ),
    };
  }
  await connectDB();
  const admin = await Admin.findById(payload.adminId);
  if (!admin || !admin.isActive) {
    return { error: NextResponse.json({ success: false, message: 'Admin not found' }, { status: 404 }) };
  }
  return { admin };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuditViewer(request);
    if ('error' in auth && auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '40', 10)));
    const action = searchParams.get('action')?.trim();
    const resourceType = searchParams.get('resourceType')?.trim();
    const adminId = searchParams.get('adminId')?.trim();
    const q = searchParams.get('q')?.trim();

    const filter: Record<string, unknown> = {};
    if (action) filter.action = action;
    if (resourceType) filter.resourceType = resourceType;
    if (adminId) filter.adminId = adminId;
    if (q) {
      filter.$or = [
        { summary: { $regex: q, $options: 'i' } },
        { resourceId: { $regex: q, $options: 'i' } },
        { adminName: { $regex: q, $options: 'i' } },
        { adminEmail: { $regex: q, $options: 'i' } },
        { action: { $regex: q, $options: 'i' } },
      ];
    }

    const [logs, total] = await Promise.all([
      AdminAuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AdminAuditLog.countDocuments(filter),
    ]);

    return NextResponse.json({
      success: true,
      logs,
      pagination: {
        page,
        limit,
        total,
        pages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    console.error('GET /api/admin/audit-logs error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load audit logs' }, { status: 500 });
  }
}
