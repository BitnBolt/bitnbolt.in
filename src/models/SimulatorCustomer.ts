import mongoose from 'mongoose';
import type { SimulatorModuleId } from '@/lib/simulator-catalog';

export interface ISimulatorCustomer extends mongoose.Document {
  userId: mongoose.Types.ObjectId;
  modules: SimulatorModuleId[];
  blocked: boolean;
  deviceId?: string;
  deviceName?: string;
  tokenHash?: string;
  firstActivatedAt?: Date;
  lastOpenedAt?: Date;
  lastCheckAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const simulatorCustomerSchema = new mongoose.Schema<ISimulatorCustomer>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    modules: [{ type: String }],
    blocked: { type: Boolean, default: false },
    deviceId: { type: String },
    deviceName: { type: String },
    tokenHash: { type: String },
    firstActivatedAt: { type: Date },
    lastOpenedAt: { type: Date },
    lastCheckAt: { type: Date },
  },
  { timestamps: true }
);

simulatorCustomerSchema.index({ tokenHash: 1 }, { unique: true, sparse: true });

const SimulatorCustomer =
  mongoose.models.SimulatorCustomer ||
  mongoose.model<ISimulatorCustomer>('SimulatorCustomer', simulatorCustomerSchema);

export default SimulatorCustomer;
