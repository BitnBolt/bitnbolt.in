import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import AdminAuditLog from '@/models/AdminAuditLog';
import type { AdminTokenPayload } from '@/lib/admin-jwt';

export type AdminActor = {
  _id?: { toString(): string } | string;
  admin_name?: string;
  email?: string;
};

export function actorFromToken(decoded: AdminTokenPayload): AdminActor {
  return {
    _id: decoded.adminId,
    admin_name: decoded.admin_name,
    email: decoded.email,
  };
}

export type AuditInput = {
  admin: AdminActor;
  action: string;
  resourceType: string;
  resourceId?: string;
  summary: string;
  meta?: Record<string, unknown>;
  request?: NextRequest | Request;
};

function requestMeta(request?: NextRequest | Request) {
  if (!request) return {};
  const headers = request.headers;
  const forwarded = headers.get('x-forwarded-for');
  const ip =
    (forwarded ? forwarded.split(',')[0]?.trim() : null) ||
    headers.get('x-real-ip') ||
    undefined;
  return {
    ip: ip || undefined,
    userAgent: headers.get('user-agent') || undefined,
  };
}

/** Persist an admin action. Never throws to callers. */
export async function logAdminAction(input: AuditInput): Promise<void> {
  try {
    await connectDB();
    const adminId = input.admin?._id ? String(input.admin._id) : '';
    if (!adminId) return;

    const { ip, userAgent } = requestMeta(input.request);
    await AdminAuditLog.create({
      adminId,
      adminName: input.admin.admin_name,
      adminEmail: input.admin.email,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ? String(input.resourceId) : undefined,
      summary: String(input.summary || input.action).slice(0, 500),
      meta: input.meta,
      ip,
      userAgent,
    });
  } catch (error) {
    console.error('logAdminAction failed:', error);
  }
}

export function auditAsync(input: AuditInput) {
  void logAdminAction(input);
}
