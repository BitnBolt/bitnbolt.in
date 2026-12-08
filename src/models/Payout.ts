import mongoose from 'mongoose';

export interface IPayout extends mongoose.Document {
  vendorId: mongoose.Types.ObjectId;
  amount: number;
  currency: string;
  method: 'bank_transfer' | 'upi' | 'other';
  utr?: string;
  paidAt: Date;
  notes?: string;
  orderIds: string[];
  status: 'recorded';
  recordedBy: mongoose.Types.ObjectId;
  recordedByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const payoutSchema = new mongoose.Schema<IPayout>(
  {
    vendorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vendor',
      required: true,
      index: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: 'INR',
    },
    method: {
      type: String,
      enum: ['bank_transfer', 'upi', 'other'],
      default: 'bank_transfer',
    },
    utr: {
      type: String,
      trim: true,
    },
    paidAt: {
      type: Date,
      required: true,
      index: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    orderIds: {
      type: [String],
      default: [],
    },
    status: {
      type: String,
      enum: ['recorded'],
      default: 'recorded',
    },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      required: true,
    },
    recordedByName: {
      type: String,
    },
  },
  { timestamps: true }
);

payoutSchema.index({ vendorId: 1, paidAt: -1 });

const Payout = mongoose.models.Payout || mongoose.model<IPayout>('Payout', payoutSchema);

export default Payout;
