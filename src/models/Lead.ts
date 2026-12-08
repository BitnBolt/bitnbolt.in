import mongoose from 'mongoose';

export type LeadType = 'contact' | 'firmware' | 'newsletter' | 'pcb';

export interface ILead {
  type: LeadType;
  name?: string;
  email: string;
  phone?: string;
  company?: string;
  service?: string;
  message?: string;
  meta?: Record<string, unknown>;
  source?: string;
  status: 'new' | 'contacted' | 'closed';
  createdAt: Date;
  updatedAt: Date;
}

const leadSchema = new mongoose.Schema<ILead>(
  {
    type: {
      type: String,
      enum: ['contact', 'firmware', 'newsletter', 'pcb'],
      required: true,
      index: true,
    },
    name: String,
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    phone: String,
    company: String,
    service: String,
    message: String,
    meta: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    source: {
      type: String,
      default: 'website',
    },
    status: {
      type: String,
      enum: ['new', 'contacted', 'closed'],
      default: 'new',
      index: true,
    },
  },
  { timestamps: true }
);

leadSchema.index({ type: 1, email: 1, createdAt: -1 });

const Lead = mongoose.models.Lead || mongoose.model<ILead>('Lead', leadSchema);

export default Lead;
