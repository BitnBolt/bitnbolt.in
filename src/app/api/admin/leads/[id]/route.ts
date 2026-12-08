import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import Lead from '@/models/Lead';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageSettings } from '@/lib/admin-rbac';
import { auditAsync } from '@/lib/admin-audit';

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

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireLeadsAdmin(request);
    if ('error' in auth && auth.error) return auth.error;
    const { admin } = auth as {
      admin: { _id: { toString(): string }; admin_name?: string; email?: string };
    };

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ success: false, message: 'Invalid id' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const status = typeof body.status === 'string' ? body.status.trim() : '';
    if (!(STATUSES as readonly string[]).includes(status)) {
      return NextResponse.json(
        { success: false, message: 'status must be new, contacted, or closed' },
        { status: 400 }
      );
    }

    const lead = await Lead.findById(id);
    if (!lead) {
      return NextResponse.json({ success: false, message: 'Lead not found' }, { status: 404 });
    }

    const previous = lead.status;
    lead.status = status as (typeof STATUSES)[number];
    await lead.save();

    auditAsync({
      admin,
      action: 'lead.status.update',
      resourceType: 'lead',
      resourceId: String(lead._id),
      summary: `Lead ${lead.email} (${lead.type}): ${previous} → ${status}`,
      meta: { type: lead.type, email: lead.email, previous, status },
      request,
    });

    return NextResponse.json({
      success: true,
      lead: {
        _id: String(lead._id),
        type: lead.type,
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        company: lead.company,
        service: lead.service,
        message: lead.message,
        source: lead.source,
        status: lead.status,
        meta: lead.meta,
        createdAt: lead.createdAt,
        updatedAt: lead.updatedAt,
      },
    });
  } catch (error) {
    console.error('PATCH /api/admin/leads/[id] error:', error);
    return NextResponse.json({ success: false, message: 'Failed to update lead' }, { status: 500 });
  }
}
