import mongoose from 'mongoose';

export type TicketReason =
  | 'wrong_item'
  | 'damaged'
  | 'not_received'
  | 'quality'
  | 'refund'
  | 'other';

export type TicketStatus =
  | 'open'
  | 'awaiting_vendor'
  | 'awaiting_buyer'
  | 'under_review'
  | 'resolved'
  | 'closed';

export type TicketSenderRole = 'buyer' | 'vendor' | 'admin';

export interface ISupportMessage {
  senderRole: TicketSenderRole;
  senderId: mongoose.Types.ObjectId;
  senderName?: string;
  body: string;
  createdAt: Date;
}

export interface ISupportTicket extends mongoose.Document {
  ticketId: string;
  orderId: string;
  orderRef?: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  vendorId: mongoose.Types.ObjectId;
  reason: TicketReason;
  subject: string;
  status: TicketStatus;
  priority: 'low' | 'normal' | 'high';
  messages: ISupportMessage[];
  resolution?: {
    outcome: 'refund' | 'partial_refund' | 'replace' | 'reject' | 'other';
    note?: string;
    resolvedBy?: mongoose.Types.ObjectId;
    resolvedByName?: string;
    resolvedAt?: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

const supportMessageSchema = new mongoose.Schema(
  {
    senderRole: {
      type: String,
      enum: ['buyer', 'vendor', 'admin'],
      required: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    senderName: String,
    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: 4000,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const supportTicketSchema = new mongoose.Schema<ISupportTicket>(
  {
    ticketId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    orderId: {
      type: String,
      required: true,
      index: true,
    },
    orderRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    vendorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vendor',
      required: true,
      index: true,
    },
    reason: {
      type: String,
      enum: ['wrong_item', 'damaged', 'not_received', 'quality', 'refund', 'other'],
      required: true,
    },
    subject: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    status: {
      type: String,
      enum: ['open', 'awaiting_vendor', 'awaiting_buyer', 'under_review', 'resolved', 'closed'],
      default: 'open',
      index: true,
    },
    priority: {
      type: String,
      enum: ['low', 'normal', 'high'],
      default: 'normal',
    },
    messages: {
      type: [supportMessageSchema],
      default: [],
    },
    resolution: {
      outcome: {
        type: String,
        enum: ['refund', 'partial_refund', 'replace', 'reject', 'other'],
      },
      note: String,
      resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
      resolvedByName: String,
      resolvedAt: Date,
    },
  },
  { timestamps: true }
);

supportTicketSchema.index({ userId: 1, createdAt: -1 });
supportTicketSchema.index({ vendorId: 1, status: 1, updatedAt: -1 });
supportTicketSchema.index({ orderId: 1, vendorId: 1 });

const SupportTicket =
  mongoose.models.SupportTicket ||
  mongoose.model<ISupportTicket>('SupportTicket', supportTicketSchema);

export default SupportTicket;
