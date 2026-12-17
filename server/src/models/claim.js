import mongoose from 'mongoose';

const { Schema } = mongoose;

const claimSchema = new Schema({
  item: { type: Schema.Types.ObjectId, ref: 'Item', required: true, immutable: true },
  claimant: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  evidence: { type: String, required: true, trim: true, minlength: 20, maxlength: 1500, select: false },
  status: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending', required: true },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date,
  reviewNote: { type: String, trim: true, maxlength: 300, select: false },
}, { timestamps: true, strict: 'throw' });

claimSchema.pre('validate', function validateReviewState() {
  const reviewed = this.status === 'accepted' || this.status === 'rejected';
  if (reviewed !== Boolean(this.reviewedBy)) {
    this.invalidate('reviewedBy', 'Reviewer must agree with claim status.');
  }
  if (reviewed !== Boolean(this.reviewedAt)) {
    this.invalidate('reviewedAt', 'Review timestamp must agree with claim status.');
  }
  if (!reviewed && this.reviewNote) {
    this.invalidate('reviewNote', 'A pending claim cannot have a review note.');
  }
});

claimSchema.index(
  { item: 1, claimant: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['pending', 'accepted'] } } },
);
claimSchema.index({ item: 1 }, { unique: true, partialFilterExpression: { status: 'accepted' } });
claimSchema.index({ item: 1, createdAt: -1, _id: -1 });
claimSchema.index({ claimant: 1, createdAt: -1, _id: -1 });

export const Claim = mongoose.model('Claim', claimSchema);
