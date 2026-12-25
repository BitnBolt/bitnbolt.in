import mongoose from 'mongoose';

export interface IPrintDownload extends mongoose.Document {
  userId: mongoose.Types.ObjectId;
  email: string;
  designKey: string;
  title: string;
  tool: string;
  fileName: string;
  material: string;
  weightG: number;
  amount: number;
  status: 'payment_pending' | 'paid';
  cashfreeOrderId?: string;
  cashfreePaymentSessionId?: string;
  paidAt?: Date;
  fileNameStored?: string;
  fileType?: string;
  fileData?: Buffer;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new mongoose.Schema<IPrintDownload>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    email: { type: String, required: true, lowercase: true, index: true },
    designKey: { type: String, required: true, index: true },
    title: { type: String, default: '' },
    tool: { type: String, default: '' },
    fileName: { type: String, default: '' },
    material: { type: String, default: 'unknown' },
    weightG: { type: Number, default: 0 },
    amount: { type: Number, required: true },
    status: { type: String, enum: ['payment_pending', 'paid'], default: 'payment_pending' },
    cashfreeOrderId: { type: String, index: true },
    cashfreePaymentSessionId: { type: String },
    paidAt: { type: Date },
    fileNameStored: { type: String },
    fileType: { type: String },
    fileData: { type: Buffer },
  },
  { timestamps: true }
);

export default mongoose.models.PrintDownload || mongoose.model<IPrintDownload>('PrintDownload', schema);
