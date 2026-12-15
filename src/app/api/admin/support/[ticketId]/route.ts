import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import SupportTicket from '@/models/SupportTicket';
import User from '@/models/User';
import Vendor from '@/models/Vendor';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageOrders } from '@/lib/admin-rbac';
import { serializeTicket } from '@/lib/support-ticket';
import { auditAsync } from '@/lib/admin-audit';
import type { TicketStatus } from '@/models/SupportTicket';
import {
  mailAsync,
  emailCustomerSupportUpdate,
  emailVendorSupportUpdate,
} from '@/lib/transactional-email';

const OUTCOMES = ['refund', 'partial_refund', 'replace', 'reject', 'other'] as const;
const STATUSES: TicketStatus[] = [
  'open',
  'awaiting_vendor',
  'awaiting_buyer',
  'under_review',
  'resolved',
  'closed',
];

async function requireOrdersAdmin(request: NextRequest) {
  const token = extractAdminToken(request);
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const payload = verifyAdminToken(token);
  if (!payload) {
    return { error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }) };
  }
  if (!canManageOrders(payload)) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Forbidden: manage_orders permission required' },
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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ ticketId: string }> }
) {
  try {
    const auth = await requireOrdersAdmin(request);
    if ('error' in auth && auth.error) return auth.error;

    const { ticketId } = await params;
    const ticket = (await SupportTicket.findOne({ ticketId })
      .populate('userId', 'name email phoneNumber')
      .populate('vendorId', 'shopName seller_name email phone')
      .lean()) as Record<string, unknown> | null;
    if (!ticket) {
      return NextResponse.json({ success: false, message: 'Ticket not found' }, { status: 404 });
    }

    const user = ticket.userId as {
      _id?: unknown;
      name?: string;
      email?: string;
      phoneNumber?: string;
    } | null;
    const vendor = ticket.vendorId as {
      _id?: unknown;
      shopName?: string;
      seller_name?: string;
      email?: string;
      phone?: string;
    } | null;

    return NextResponse.json({
      success: true,
      ticket: serializeTicket(ticket as never, {
        buyer: user
          ? {
              _id: String(user._id || ticket.userId),
              name: user.name,
              email: user.email,
              phoneNumber: user.phoneNumber,
            }
          : null,
        vendor: vendor
          ? {
              _id: String(vendor._id || ticket.vendorId),
              shopName: vendor.shopName,
              seller_name: vendor.seller_name,
              email: vendor.email,
              phone: vendor.phone,
            }
          : null,
      }),
    });
  } catch (error) {
    console.error('GET /api/admin/support/[ticketId] error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load ticket' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ ticketId: string }> }
) {
  try {
    const auth = await requireOrdersAdmin(request);
    if ('error' in auth && auth.error) return auth.error;
    const { admin } = auth as {
      admin: { _id: { toString(): string }; admin_name?: string; email?: string };
    };

    const { ticketId } = await params;
    const body = await request.json().catch(() => ({}));
    const ticket = await SupportTicket.findOne({ ticketId });
    if (!ticket) {
      return NextResponse.json({ success: false, message: 'Ticket not found' }, { status: 404 });
    }

    if (typeof body.status === 'string' && STATUSES.includes(body.status)) {
      ticket.status = body.status;
    }
    if (body.priority === 'low' || body.priority === 'normal' || body.priority === 'high') {
      ticket.priority = body.priority;
    }

    if (body.resolve === true || body.outcome) {
      const outcome = OUTCOMES.includes(body.outcome) ? body.outcome : 'other';
      ticket.resolution = {
        outcome,
        note: typeof body.note === 'string' ? body.note.trim() : undefined,
        resolvedBy: admin._id as unknown as import('mongoose').Types.ObjectId,
        resolvedByName: admin.admin_name || admin.email || 'admin',
        resolvedAt: new Date(),
      };
      ticket.status = body.status === 'closed' ? 'closed' : 'resolved';
      if (typeof body.note === 'string' && body.note.trim()) {
        ticket.messages.push({
          senderRole: 'admin',
          senderId: admin._id as unknown as import('mongoose').Types.ObjectId,
          senderName: admin.admin_name || admin.email || 'Admin',
          body: `Resolution (${outcome}): ${body.note.trim()}`,
          createdAt: new Date(),
        });
      }
    }

    if (typeof body.body === 'string' && body.body.trim()) {
      ticket.messages.push({
        senderRole: 'admin',
        senderId: admin._id as unknown as import('mongoose').Types.ObjectId,
        senderName: admin.admin_name || admin.email || 'Admin',
        body: body.body.trim(),
        createdAt: new Date(),
      });
      if (!body.resolve && !body.outcome) {
        ticket.status = 'under_review';
      }
    }

    await ticket.save();

    const resolved = Boolean(body.resolve === true || body.outcome);
    if (resolved) {
      mailAsync(async () => {
        const [user, vendor] = await Promise.all([
          User.findById(ticket.userId).select('email name'),
          Vendor.findById(ticket.vendorId).select('email seller_name shopName'),
        ]);
        if (user?.email) {
          await emailCustomerSupportUpdate({
            to: user.email,
            name: user.name,
            ticketId: ticket.ticketId,
            subject: ticket.subject,
            kind: 'resolved',
          });
        }
        if (vendor?.email) {
          await emailVendorSupportUpdate({
            to: vendor.email,
            name: vendor.seller_name || vendor.shopName,
            ticketId: ticket.ticketId,
            subject: ticket.subject,
            kind: 'resolved',
          });
        }
      });
    }

    auditAsync({
      admin,
      action: resolved ? 'support.resolve' : 'support.update',
      resourceType: 'support_ticket',
      resourceId: ticket.ticketId,
      summary: resolved
        ? `Resolved ticket ${ticket.ticketId} (${ticket.resolution?.outcome || 'other'})`
        : `Updated ticket ${ticket.ticketId} → ${ticket.status}`,
      meta: {
        status: ticket.status,
        priority: ticket.priority,
        outcome: ticket.resolution?.outcome || null,
        replied: Boolean(typeof body.body === 'string' && body.body.trim()),
      },
      request,
    });

    return NextResponse.json({
      success: true,
      message: 'Ticket updated',
      ticket: serializeTicket(ticket.toObject() as never),
    });
  } catch (error) {
    console.error('PATCH /api/admin/support/[ticketId] error:', error);
    return NextResponse.json({ success: false, message: 'Failed to update ticket' }, { status: 500 });
  }
}
