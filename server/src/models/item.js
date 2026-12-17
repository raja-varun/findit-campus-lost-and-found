import mongoose from 'mongoose';

const { Schema } = mongoose;

export const ITEM_CATEGORIES = Object.freeze([
  'electronics', 'accessories', 'clothing', 'bags', 'documents', 'keys', 'books', 'other',
]);
export const ITEM_KINDS = Object.freeze(['lost', 'found']);
export const ITEM_STATUSES = Object.freeze(['open', 'claim_accepted', 'recovered']);
export const IMAGE_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$/;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const imageSchema = new Schema({
  key: {
    type: String,
    required: true,
    select: false,
    match: IMAGE_KEY_PATTERN,
  },
  mimeType: { type: String, enum: ['image/webp'], required: true },
  byteLength: { type: Number, min: 1, max: MAX_IMAGE_BYTES, required: true, validate: Number.isInteger },
  width: { type: Number, min: 1, max: 4096, required: true, validate: Number.isInteger },
  height: { type: Number, min: 1, max: 4096, required: true, validate: Number.isInteger },
}, { _id: false, strict: 'throw' });

const moderationSchema = new Schema({
  actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  reason: { type: String, required: true, trim: true, minlength: 5, maxlength: 300 },
  changedAt: { type: Date, required: true },
}, { _id: false, strict: 'throw' });

const itemSchema = new Schema({
  reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  kind: { type: String, enum: ITEM_KINDS, required: true, immutable: true },
  title: { type: String, trim: true, minlength: 3, maxlength: 100, required: true },
  description: { type: String, trim: true, minlength: 10, maxlength: 1000, required: true },
  category: { type: String, enum: ITEM_CATEGORIES, required: true },
  location: { type: String, trim: true, minlength: 2, maxlength: 100, required: true },
  occurredOn: {
    type: Date,
    required: true,
    validate: {
      validator: (value) => value.getTime() % 86_400_000 === 0,
      message: 'Occurrence dates must be stored at midnight UTC.',
    },
  },
  status: { type: String, enum: ITEM_STATUSES, default: 'open', required: true },
  visibility: { type: String, enum: ['visible', 'hidden'], default: 'visible', required: true },
  withdrawnAt: { type: Date, default: null },
  image: { type: imageSchema },
  acceptedClaim: { type: Schema.Types.ObjectId, ref: 'Claim' },
  recoveredAt: Date,
  claimRevision: { type: Number, min: 0, default: 0, validate: Number.isInteger, select: false },
  moderation: { type: moderationSchema, select: false },
}, { timestamps: true, strict: 'throw' });

itemSchema.pre('validate', function validateRecoveryState() {
  if (this.kind === 'lost' && this.status === 'claim_accepted') {
    this.invalidate('status', 'Only found items can have an accepted claim.');
  }
  const needsClaim = this.kind === 'found' && this.status !== 'open';
  if (needsClaim !== Boolean(this.acceptedClaim)) {
    this.invalidate('acceptedClaim', 'Accepted claim must agree with item kind and status.');
  }
  if ((this.status === 'recovered') !== Boolean(this.recoveredAt)) {
    this.invalidate('recoveredAt', 'Recovery timestamp must agree with item status.');
  }
});

itemSchema.index({ reporter: 1, createdAt: -1, _id: -1 });
itemSchema.index({ visibility: 1, status: 1, createdAt: -1, _id: -1 });
itemSchema.index({ visibility: 1, status: 1, kind: 1, category: 1, occurredOn: 1 });
itemSchema.index({ 'image.key': 1 }, { sparse: true });

export const Item = mongoose.model('Item', itemSchema);
