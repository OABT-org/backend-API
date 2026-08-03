import { Schema, model, Document, Types } from 'mongoose';

// Immutable record of every privileged admin/moderation action
export interface AuditLogDocument extends Document {
  _id: Types.ObjectId;
  actorId: Types.ObjectId;       // admin who performed the action
  action: string;                 // e.g. 'USER_SUSPENDED', 'BOOK_APPROVED'
  targetType: string;             // e.g. 'user', 'book', 'report'
  targetId: Types.ObjectId;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  reason?: string;
  createdAt: Date;
}

const auditLogSchema = new Schema<AuditLogDocument>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    action: { type: String, required: true, trim: true, index: true },
    targetType: { type: String, required: true, trim: true, index: true },
    targetId: { type: Schema.Types.ObjectId, required: true, index: true },
    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
    reason: { type: String, trim: true, maxlength: 1000 }
  },
  {
    timestamps: { createdAt: true, updatedAt: false }, // append-only, never updated
    toJSON: {
      virtuals: true,
      transform: (_doc, ret) => {
        ret.id = ret._id;
        (ret as Record<string,unknown>)._id = undefined;
        (ret as Record<string,unknown>).__v = undefined;
        return ret;
      }
    }
  }
);

auditLogSchema.index({ actorId: 1, createdAt: -1 });
auditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });

export default model<AuditLogDocument>('AuditLog', auditLogSchema);
