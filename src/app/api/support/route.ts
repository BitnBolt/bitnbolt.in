import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import SupportTicket from '@/models/SupportTicket';
import Vendor from '@/models/Vendor';
import Admin from '@/models/Admin';
import {
  mailAsync,
  emailCustomerSupportUpdate,
  emailVendorSupportUpdate,
  emailAdminSupportAlert,
} from '@/lib/transactional-email';
import {
  findOpenTicket,
  generateTicketId,
  isValidReason,
  serializeTicket,
} from '@/lib/support-ticket';
import mongoose from 'mongoose';

export async function GET(req: Request) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    await connectDB();
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '20', 10)));

    const filter: Record<string, unknown> = { userId: session.user.id };
    if (status) filter.status = status;

    const [tickets, total] = await Promise.all([
      SupportTicket.find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('vendorId', 'shopName seller_name')
        .lean(),
      SupportTicket.countDocuments(filter),
    ]);

    return NextResponse.json({
      success: true,
      tickets: tickets.map((t) => {
        const vendor = t.vendorId as unknown as {
          _id?: unknown;
          shopName?: string;
          seller_name?: string;
        } | null;
        return serializeTicket(t as never, {
          vendor: vendor
            ? {
                _id: String(vendor._id || t.vendorId),
                shopName: vendor.shopName,
                seller_name: vendor.seller_name,
              }
            : null,
        });
      }),
      pagination: {
        page,
        limit,
        total,
        pages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    console.error('GET /api/support error:', error);
    return NextResponse.json({ message: 'Failed to load tickets' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
    const vendorId = typeof body.vendorId === 'string' ? body.vendorId.trim() : '';
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const reason = body.reason;

    if (!orderId || !vendorId) {
      return NextResponse.json({ message: 'orderId and vendorId are required' }, { status: 400 });
    }
    if (!isValidReason(reason)) {
      return NextResponse.json({ message: 'Invalid reason' }, { status: 400 });
    }
    if (!subject || subject.length < 3) {
      return NextResponse.json({ message: 'Subject must be at least 3 characters' }, { status: 400 });
    }
    if (!description || description.length < 5) {
      return NextResponse.json(
        { message: 'Please describe the issue (at least 5 characters)' },
        { status: 400 }
      );
    }
    if (!mongoose.Types.ObjectId.isValid(vendorId)) {
      return NextResponse.json({ message: 'Invalid vendorId' }, { status: 400 });
    }

    await connectDB();

    const order = await Order.findOne({ orderId });
    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }
    if (String(order.userId) !== session.user.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }

    const hasVendor = order.items.some((item: { vendorId?: unknown }) => String(item.vendorId) === vendorId);
    if (!hasVendor) {
      return NextResponse.json(
        { message: 'Selected vendor is not part of this order' },
        { status: 400 }
      );
    }

    const vendor = await Vendor.findById(vendorId).select('_id shopName seller_name email');
    if (!vendor) {
      return NextResponse.json({ message: 'Vendor not found' }, { status: 404 });
    }

    const existing = await findOpenTicket(orderId, vendorId);
    if (existing) {
      return NextResponse.json(
        {
          message: 'An open ticket already exists for this order and seller',
          ticketId: existing.ticketId,
        },
        { status: 409 }
      );
    }

    const ticket = await SupportTicket.create({
      ticketId: generateTicketId(),
      orderId,
      orderRef: order._id,
      userId: session.user.id,
      vendorId,
      reason,
      subject,
      status: 'awaiting_vendor',
      priority: 'normal',
      messages: [
        {
          senderRole: 'buyer',
          senderId: session.user.id,
          senderName: session.user.name || session.user.email || 'Buyer',
          body: description,
          createdAt: new Date(),
        },
      ],
    });

    if (session.user.email) {
      mailAsync(() =>
        emailCustomerSupportUpdate({
          to: session.user.email as string,
          name: session.user.name || undefined,
          ticketId: ticket.ticketId,
          subject,
          kind: 'created',
        })
      );
    }

    if (vendor.email) {
      mailAsync(() =>
        emailVendorSupportUpdate({
          to: vendor.email,
          name: vendor.seller_name || vendor.shopName,
          ticketId: ticket.ticketId,
          subject,
          kind: 'created',
        })
      );
    }

    mailAsync(async () => {
      const admins = await Admin.find({ isActive: true }).select('email admin_name').limit(10);
      await Promise.all(
        admins.map((admin) => {
          if (!admin.email) return Promise.resolve();
          return emailAdminSupportAlert({
            to: admin.email,
            name: admin.admin_name,
            ticketId: ticket.ticketId,
            subject,
            kind: 'created',
          });
        })
      );
    });

    return NextResponse.json(
      {
        success: true,
        message: 'Support ticket created',
        ticket: serializeTicket(ticket.toObject() as never, {
          vendor: {
            _id: String(vendor._id),
            shopName: vendor.shopName,
            seller_name: vendor.seller_name,
          },
        }),
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/support error:', error);
    return NextResponse.json({ message: 'Failed to create ticket' }, { status: 500 });
  }
}
