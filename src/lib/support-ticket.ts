import mongoose from 'mongoose';
import SupportTicket, { type TicketReason, type TicketStatus } from '@/models/SupportTicket';

export const TICKET_REASONS: Array<{ value: TicketReason; label: string }> = [
  { value: 'wrong_item', label: 'Wrong item received' },
  { value: 'damaged', label: 'Damaged / defective' },
  { value: 'not_received', label: 'Not received' },
  { value: 'quality', label: 'Quality issue' },
  { value: 'refund', label: 'Refund request' },
  { value: 'other', label: 'Other' },
];

export const OPEN_STATUSES: TicketStatus[] = [
  'open',
  'awaiting_vendor',
  'awaiting_buyer',
  'under_review',
];

export function isOpenStatus(status: TicketStatus) {
  return OPEN_STATUSES.includes(status);
}

export function generateTicketId() {
  return `TK-${new Date().getFullYear()}-${String(Date.now()).slice(-7)}`;
}

export function isValidReason(value: unknown): value is TicketReason {
  return TICKET_REASONS.some((r) => r.value === value);
}

export async function findOpenTicket(orderId: string, vendorId: string) {
  return SupportTicket.findOne({
    orderId,
    vendorId,
    status: { $in: OPEN_STATUSES },
  });
}

export function serializeTicket(
  ticket: {
    _id: unknown;
    ticketId: string;
    orderId: string;
    userId: unknown;
    vendorId: unknown;
    reason: string;
    subject: string;
    status: string;
    priority: string;
    messages?: Array<{
      _id?: unknown;
      senderRole: string;
      senderId: unknown;
      senderName?: string;
      body: string;
      createdAt: Date | string;
    }>;
    resolution?: unknown;
    createdAt?: Date | string;
    updatedAt?: Date | string;
  },
  extras?: Record<string, unknown>
) {
  return {
    _id: String(ticket._id),
    ticketId: ticket.ticketId,
    orderId: ticket.orderId,
    userId: String(ticket.userId),
    vendorId: String(
      ticket.vendorId && typeof ticket.vendorId === 'object' && '_id' in (ticket.vendorId as object)
        ? (ticket.vendorId as { _id: unknown })._id
        : ticket.vendorId
    ),
    reason: ticket.reason,
    subject: ticket.subject,
    status: ticket.status,
    priority: ticket.priority,
    messages: (ticket.messages || []).map((m) => ({
      _id: m._id ? String(m._id) : undefined,
      senderRole: m.senderRole,
      senderId: String(m.senderId),
      senderName: m.senderName,
      body: m.body,
      createdAt: m.createdAt,
    })),
    resolution: ticket.resolution || null,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    ...extras,
  };
}

export function asObjectId(id: string) {
  return new mongoose.Types.ObjectId(id);
}
