import mongoose from 'mongoose';

export type CashfreeModeSetting = 'env' | 'sandbox' | 'production';

export interface IPlatformSettings extends mongoose.Document {
  key: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  cashfreeMode: CashfreeModeSetting;
  onlinePaymentEnabled: boolean;
  codEnabled: boolean;
  guestCheckoutEnabled: boolean;
  vendorSignupEnabled: boolean;
  updatedBy?: mongoose.Types.ObjectId;
  updatedByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const platformSettingsSchema = new mongoose.Schema<IPlatformSettings>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    maintenanceMode: {
      type: Boolean,
      default: false,
    },
    maintenanceMessage: {
      type: String,
      default: 'BitnBolt is temporarily down for maintenance. Please check back soon.',
      maxlength: 500,
    },
    cashfreeMode: {
      type: String,
      enum: ['env', 'sandbox', 'production'],
      default: 'env',
    },
    onlinePaymentEnabled: {
      type: Boolean,
      default: true,
    },
    codEnabled: {
      type: Boolean,
      default: true,
    },
    guestCheckoutEnabled: {
      type: Boolean,
      default: true,
    },
    vendorSignupEnabled: {
      type: Boolean,
      default: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
    },
    updatedByName: String,
  },
  { timestamps: true }
);

const PlatformSettings =
  mongoose.models.PlatformSettings ||
  mongoose.model<IPlatformSettings>('PlatformSettings', platformSettingsSchema);

export default PlatformSettings;
