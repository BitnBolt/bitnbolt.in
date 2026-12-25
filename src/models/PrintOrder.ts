import mongoose from 'mongoose';

export type PrintOrderStatus = 'payment_pending' | 'paid' | 'printing' | 'shipped' | 'completed' | 'cancelled';

export interface IPrintOrder extends mongoose.Document {
  userId: mongoose.Types.ObjectId;
  email: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
  title: string;
  tool: string;
  material: string;
  color: string;
  quality: string;
  quantity: number;
  weightG: number;
  rush: boolean;
  notes: string;
  amount: number;
  quote: Record<string, unknown>;
  status: PrintOrderStatus;
  cashfreeOrderId?: string;
  cashfreePaymentSessionId?: string;
  paidAt?: Date;
  fileName?: string;
  fileType?: string;
  fileData?: Buffer;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new mongoose.Schema<IPrintOrder>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    email: { type: String, required: true, lowercase: true },
    name: { type: String, required: true },
    phone: { type: String, required: true },
    address: { type: String, required: true },
    city: { type: String, required: true },
    pincode: { type: String, required: true },
    title: { type: String, default: '' },
    tool: { type: String, default: '' },
    material: { type: String, default: 'unknown' },
    color: { type: String, default: '' },
    quality: { type: String, default: 'standard' },
    quantity: { type: Number, default: 1 },
    weightG: { type: Number, required: true },
    rush: { type: Boolean, default: false },
    notes: { type: String, default: '' },
    amount: { type: Number, required: true },
    quote: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['payment_pending', 'paid', 'printing', 'shipped', 'completed', 'cancelled'],
      default: 'payment_pending',
      index: true,
    },
    cashfreeOrderId: { type: String, index: true },
    cashfreePaymentSessionId: { type: String },
    paidAt: { type: Date },
    fileName: { type: String },
    fileType: { type: String },
    fileData: { type: Buffer },
  },
  { timestamps: true }
);

export default mongoose.models.PrintOrder || mongoose.model<IPrintOrder>('PrintOrder', schema);
