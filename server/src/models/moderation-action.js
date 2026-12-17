import mongoose from 'mongoose';

const { Schema } = mongoose;
const moderationActionSchema = new Schema({
  actor: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  report: { type: Schema.Types.ObjectId, ref: 'Item', required: true, immutable: true },
  action: { type: String, enum: ['hide', 'restore'], required: true, immutable: true },
  reason: { type: String, trim: true, minlength: 5, maxlength: 300, required: true, immutable: true },
  createdAt: { type: Date, required: true, immutable: true },
}, { strict: 'throw' });

moderationActionSchema.index({ createdAt: -1, _id: -1 });
moderationActionSchema.index({ report: 1, createdAt: -1, _id: -1 });

export const ModerationAction = mongoose.model('ModerationAction', moderationActionSchema);
