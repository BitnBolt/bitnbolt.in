import mongoose from 'mongoose';

export interface IAdminAuditLog extends mongoose.Document {
  adminId: mongoose.Types.ObjectId;
  adminName?: string;
  adminEmail?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  summary: string;
  meta?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
  createdAt: Date;
}

const adminAuditLogSchema = new mongoose.Schema<IAdminAuditLog>(
  {
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      required: true,
      index: true,
    },
    adminName: String,
    adminEmail: String,
    action: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    resourceType: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    resourceId: {
      type: String,
      trim: true,
      index: true,
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    meta: {
      type: mongoose.Schema.Types.Mixed,
    },
    ip: String,
    userAgent: String,
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

adminAuditLogSchema.index({ createdAt: -1 });
adminAuditLogSchema.index({ resourceType: 1, createdAt: -1 });

const AdminAuditLog =
  mongoose.models.AdminAuditLog ||
  mongoose.model<IAdminAuditLog>('AdminAuditLog', adminAuditLogSchema);

export default AdminAuditLog;
