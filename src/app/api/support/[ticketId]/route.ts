import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import SupportTicket from '@/models/SupportTicket';
import { serializeTicket } from '@/lib/support-ticket';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ ticketId: string }> }
) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const { ticketId } = await params;
    await connectDB();

    const ticket = await SupportTicket.findOne({ ticketId })
      .populate('vendorId', 'shopName seller_name email')
      .lean() as { userId?: unknown; vendorId?: unknown; [key: string]: unknown } | null;

    if (!ticket) {
      return NextResponse.json({ message: 'Ticket not found' }, { status: 404 });
    }
    if (String(ticket.userId) !== session.user.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }

    const vendor = ticket.vendorId as unknown as {
      _id?: unknown;
      shopName?: string;
      seller_name?: string;
      email?: string;
    } | null;

    return NextResponse.json({
      success: true,
      ticket: serializeTicket(ticket as never, {
        vendor: vendor
          ? {
              _id: String(vendor._id || ticket.vendorId),
              shopName: vendor.shopName,
              seller_name: vendor.seller_name,
              email: vendor.email,
            }
          : null,
      }),
    });
  } catch (error) {
    console.error('GET /api/support/[ticketId] error:', error);
    return NextResponse.json({ message: 'Failed to load ticket' }, { status: 500 });
  }
}
