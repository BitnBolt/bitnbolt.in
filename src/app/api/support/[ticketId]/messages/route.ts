import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import SupportTicket from '@/models/SupportTicket';
import Vendor from '@/models/Vendor';
import { isOpenStatus, serializeTicket } from '@/lib/support-ticket';
import type { TicketStatus } from '@/models/SupportTicket';
import { mailAsync, emailVendorSupportUpdate } from '@/lib/transactional-email';

export async function POST(
  req: Request,
  { params }: { params: Promise<{ ticketId: string }> }
) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const { ticketId } = await params;
    const body = await req.json().catch(() => ({}));
    const text = typeof body.body === 'string' ? body.body.trim() : '';
    if (!text || text.length < 1) {
      return NextResponse.json({ message: 'Message body is required' }, { status: 400 });
    }

    await connectDB();
    const ticket = await SupportTicket.findOne({ ticketId });
    if (!ticket) {
      return NextResponse.json({ message: 'Ticket not found' }, { status: 404 });
    }
    if (String(ticket.userId) !== session.user.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }
    if (!isOpenStatus(ticket.status as TicketStatus)) {
      return NextResponse.json({ message: 'This ticket is closed' }, { status: 400 });
    }

    ticket.messages.push({
      senderRole: 'buyer',
      senderId: session.user.id as unknown as import('mongoose').Types.ObjectId,
      senderName: session.user.name || session.user.email || 'Buyer',
      body: text,
      createdAt: new Date(),
    });
    ticket.status = 'awaiting_vendor';
    await ticket.save();

    mailAsync(async () => {
      const vendor = await Vendor.findById(ticket.vendorId).select('email seller_name shopName');
      if (!vendor?.email) return;
      await emailVendorSupportUpdate({
        to: vendor.email,
        name: vendor.seller_name || vendor.shopName,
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
    console.error('POST /api/support/[ticketId]/messages error:', error);
    return NextResponse.json({ message: 'Failed to send message' }, { status: 500 });
  }
}
