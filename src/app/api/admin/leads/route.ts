import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import Lead, { type LeadType } from '@/models/Lead';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageSettings } from '@/lib/admin-rbac';

const LEAD_TYPES: LeadType[] = ['contact', 'firmware', 'newsletter', 'pcb'];
const STATUSES = ['new', 'contacted', 'closed'] as const;

async function requireLeadsAdmin(request: NextRequest) {
  const token = extractTokenFromHeader(request.headers.get('authorization'));
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const payload = verifyAdminToken(token);
  if (!payload) {
    return { error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }) };
  }
  if (!canManageSettings(payload)) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Forbidden: manage_settings permission required' },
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
    const auth = await requireLeadsAdmin(request);
    if ('error' in auth && auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '40', 10)));
    const type = searchParams.get('type')?.trim() as LeadType | undefined;
    const status = searchParams.get('status')?.trim();
    const q = searchParams.get('q')?.trim();

    const filter: Record<string, unknown> = {};
    if (type && LEAD_TYPES.includes(type)) filter.type = type;
    if (status && (STATUSES as readonly string[]).includes(status)) filter.status = status;
    if (q) {
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { email: { $regex: q, $options: 'i' } },
        { company: { $regex: q, $options: 'i' } },
        { phone: { $regex: q, $options: 'i' } },
        { message: { $regex: q, $options: 'i' } },
        { service: { $regex: q, $options: 'i' } },
      ];
    }

    const [leads, total, statusCounts, typeCounts] = await Promise.all([
      Lead.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Lead.countDocuments(filter),
      Lead.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Lead.aggregate([{ $group: { _id: '$type', count: { $sum: 1 } } }]),
    ]);

    return NextResponse.json({
      success: true,
      leads,
      pagination: {
        page,
        limit,
        total,
        pages: Math.max(1, Math.ceil(total / limit)),
      },
      counts: {
        byStatus: Object.fromEntries(statusCounts.map((r) => [r._id || 'unknown', r.count])),
        byType: Object.fromEntries(typeCounts.map((r) => [r._id || 'unknown', r.count])),
      },
    });
  } catch (error) {
    console.error('GET /api/admin/leads error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load leads' }, { status: 500 });
  }
}
