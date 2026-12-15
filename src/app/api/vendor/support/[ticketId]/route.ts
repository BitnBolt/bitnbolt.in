import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import SupportTicket from '@/models/SupportTicket';
import Vendor from '@/models/Vendor';
import User from '@/models/User';
import { extractVendorToken, verifyVendorToken } from '@/lib/vendor-jwt';
import { isOpenStatus, serializeTicket } from '@/lib/support-ticket';
import type { TicketStatus } from '@/models/SupportTicket';
import { mailAsync, emailCustomerSupportUpdate } from '@/lib/transactional-email';

async function requireVendor(request: NextRequest) {
  const token = extractVendorToken(request);
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const payload = verifyVendorToken(token);
  if (!payload) {
    return { error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }) };
  }
  await connectDB();
  const vendor = await Vendor.findById(payload.vendorId).select('_id shopName seller_name');
  if (!vendor) {
    return { error: NextResponse.json({ success: false, message: 'Vendor not found' }, { status: 404 }) };
  }
  return { vendor };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ ticketId: string }> }
) {
  try {
    const auth = await requireVendor(request);
    if ('error' in auth && auth.error) return auth.error;
    const { vendor } = auth;

    const { ticketId } = await params;
    const ticket = await SupportTicket.findOne({ ticketId, vendorId: vendor._id })
      .populate('userId', 'name email phoneNumber')
      .lean() as { userId?: unknown; [key: string]: unknown } | null;
    if (!ticket) {
      return NextResponse.json({ success: false, message: 'Ticket not found' }, { status: 404 });
    }

    const user = ticket.userId as unknown as {
      _id?: unknown;
      name?: string;
      email?: string;
      phoneNumber?: string;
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
      }),
    });
  } catch (error) {
    console.error('GET /api/vendor/support/[ticketId] error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load ticket' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ ticketId: string }> }
) {
  try {
    const auth = await requireVendor(request);
    if ('error' in auth && auth.error) return auth.error;
    const { vendor } = auth;

    const { ticketId } = await params;
    const body = await request.json().catch(() => ({}));
    const text = typeof body.body === 'string' ? body.body.trim() : '';
    if (!text) {
      return NextResponse.json({ success: false, message: 'Message body is required' }, { status: 400 });
    }

    const ticket = await SupportTicket.findOne({ ticketId, vendorId: vendor._id });
    if (!ticket) {
      return NextResponse.json({ success: false, message: 'Ticket not found' }, { status: 404 });
    }
    if (!isOpenStatus(ticket.status as TicketStatus)) {
      return NextResponse.json({ success: false, message: 'This ticket is closed' }, { status: 400 });
    }

    ticket.messages.push({
      senderRole: 'vendor',
      senderId: vendor._id,
      senderName: vendor.shopName || vendor.seller_name || 'Seller',
      body: text,
      createdAt: new Date(),
    });
    ticket.status = 'awaiting_buyer';
    await ticket.save();

    mailAsync(async () => {
      const user = await User.findById(ticket.userId).select('email name');
      if (!user?.email) return;
      await emailCustomerSupportUpdate({
        to: user.email,
        name: user.name,
        ticketId: ticket.ticketId,
        subject: ticket.subject,
        kind: 'reply',
      });
    });

    return NextResponse.json({
      success: true,
      ticket: serializeTicket(ticket.toObject() as never),
    });
  } catch (error) {
    console.error('POST /api/vendor/support/[ticketId] error:', error);
    return NextResponse.json({ success: false, message: 'Failed to reply' }, { status: 500 });
  }
}
