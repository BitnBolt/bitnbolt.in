import mongoose from 'mongoose';

export interface ISimulatorLogin extends mongoose.Document {
  loginId: string;
  pollHash: string;
  deviceId: string;
  deviceName: string;
  status: 'pending' | 'approved' | 'denied';
  denyReason?: string;
  userId?: mongoose.Types.ObjectId;
  desktopToken?: string;
  expiresAt: Date;
  createdAt: Date;
}

const simulatorLoginSchema = new mongoose.Schema<ISimulatorLogin>({
  loginId: { type: String, required: true, unique: true },
  pollHash: { type: String, required: true },
  deviceId: { type: String, required: true },
  deviceName: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'approved', 'denied'], default: 'pending' },
  denyReason: { type: String },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  desktopToken: { type: String },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now },
});

simulatorLoginSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const SimulatorLogin =
  mongoose.models.SimulatorLogin ||
  mongoose.model<ISimulatorLogin>('SimulatorLogin', simulatorLoginSchema);

export default SimulatorLogin;
