import mongoose from 'mongoose';

/** certificate_fee: intern pays BitnBolt. stipend: BitnBolt pays the intern (recorded manually). */
export type CareerPaymentKind = 'certificate_fee' | 'stipend';
export type CareerPaymentStatus = 'created' | 'paid' | 'failed';

export interface ICareerPayment extends mongoose.Document {
  applicationId: mongoose.Types.ObjectId;
  kind: CareerPaymentKind;
  amount: number;
  currency: string;
  status: CareerPaymentStatus;
  cashfreeOrderId?: string;
  cashfreePaymentSessionId?: string;
  cashfreePaymentId?: string;
  method?: string;
  reference?: string;
  notes?: string;
  paidAt?: Date;
  recordedBy?: string;
  recordedByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const careerPaymentSchema = new mongoose.Schema<ICareerPayment>(
  {
    applicationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CareerApplication',
      required: true,
      index: true,
    },
    kind: { type: String, enum: ['certificate_fee', 'stipend'], required: true },
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, default: 'INR' },
    status: { type: String, enum: ['created', 'paid', 'failed'], default: 'created' },
    cashfreeOrderId: { type: String },
    cashfreePaymentSessionId: { type: String },
    cashfreePaymentId: { type: String },
    method: { type: String, trim: true },
    reference: { type: String, trim: true },
    notes: { type: String, trim: true },
    paidAt: { type: Date },
    recordedBy: { type: String },
    recordedByName: { type: String },
  },
  { timestamps: true }
);

careerPaymentSchema.index({ cashfreeOrderId: 1 }, { unique: true, sparse: true });

const CareerPayment =
  mongoose.models.CareerPayment ||
  mongoose.model<ICareerPayment>('CareerPayment', careerPaymentSchema);

export default CareerPayment;
