import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  displayName: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    maxlength: 254,
    match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  },
  passwordHash: { type: String, required: true, select: false, maxlength: 512 },
  role: { type: String, enum: ['user', 'admin'], default: 'user', required: true },
}, { timestamps: true, strict: 'throw' });

userSchema.index({ email: 1 }, { unique: true });

export const User = mongoose.model('User', userSchema);
