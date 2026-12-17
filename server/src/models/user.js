import mongoose from 'mongoose';

export function isValidEmail(email) {
  if (email.length > 254) return false;
  const [local, domain, extra] = email.split('@');
  if (extra !== undefined || !domain || local.length > 64) return false;

  const labels = domain.split('.');
  return local.split('.').every((part) => /^[a-z\d!#$%&'*+/=?^_`{|}~-]+$/i.test(part))
    && labels.length >= 2
    && labels.every((label) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label));
}

const userSchema = new mongoose.Schema({
  displayName: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    maxlength: 254,
    validate: { validator: isValidEmail, message: 'Email address is invalid.' },
  },
  passwordHash: { type: String, required: true, select: false, maxlength: 512 },
  role: { type: String, enum: ['user', 'admin'], default: 'user', required: true },
}, { timestamps: true, strict: 'throw' });

userSchema.index({ email: 1 }, { unique: true });

export const User = mongoose.model('User', userSchema);
