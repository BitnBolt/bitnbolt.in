import mongoose from 'mongoose';
import type { SimulatorModuleId } from '@/lib/simulator-catalog';

export interface ISimulatorOrder extends mongoose.Document {
  orderId: string;
  userId: mongoose.Types.ObjectId;
  modules: SimulatorModuleId[];
  amount: number;
  currency: string;
  status: 'created' | 'paid' | 'failed';
  source: 'cashfree' | 'dev';
  cashfreePaymentSessionId?: string;
  cashfreePaymentId?: string;
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const simulatorOrderSchema = new mongoose.Schema<ISimulatorOrder>(
  {
    orderId: { type: String, required: true, unique: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    modules: [{ type: String, required: true }],
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, default: 'INR' },
    status: { type: String, enum: ['created', 'paid', 'failed'], default: 'created' },
    source: { type: String, enum: ['cashfree', 'dev'], default: 'cashfree' },
    cashfreePaymentSessionId: { type: String },
    cashfreePaymentId: { type: String },
    paidAt: { type: Date },
  },
  { timestamps: true }
);

const SimulatorOrder =
  mongoose.models.SimulatorOrder ||
  mongoose.model<ISimulatorOrder>('SimulatorOrder', simulatorOrderSchema);

export default SimulatorOrder;
