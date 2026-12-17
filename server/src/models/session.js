import mongoose from 'mongoose';

const sessionSchema = new mongoose.Schema({
  tokenDigest: { type: String, required: true, match: /^[0-9a-f]{64}$/, select: false },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  expiresAt: { type: Date, required: true },
}, { timestamps: true, strict: 'throw' });

sessionSchema.index({ tokenDigest: 1 }, { unique: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Session = mongoose.model('Session', sessionSchema);
