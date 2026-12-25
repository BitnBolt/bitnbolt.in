import mongoose from 'mongoose';

export interface ISimulatorSettings extends mongoose.Document {
  key: string;
  prices: Record<string, number>;
  updatedAt: Date;
}

const simulatorSettingsSchema = new mongoose.Schema<ISimulatorSettings>({
  key: { type: String, default: 'default', unique: true },
  prices: { type: Map, of: Number, default: {} },
  updatedAt: { type: Date, default: Date.now },
});

const SimulatorSettings =
  mongoose.models.SimulatorSettings ||
  mongoose.model<ISimulatorSettings>('SimulatorSettings', simulatorSettingsSchema);

export default SimulatorSettings;
