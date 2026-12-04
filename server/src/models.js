import mongoose from 'mongoose';
import { playerRoles } from '@just-play/cricket';

export const { Schema } = mongoose;
export const ref = (model, options = {}) => ({
  type: Schema.Types.ObjectId,
  ref: model,
  ...options,
});
export const model = mongoose.model.bind(mongoose);
export const timestamps = { timestamps: true };

const userSchema = new Schema(
  {
    name: { type: String, required: true },
    username: { type: String, required: true, unique: true },
    email: { type: String, unique: true, sparse: true, select: false },
    phone: { type: String, unique: true, sparse: true, select: false },
    passwordHash: { type: String, required: true, select: false },
    avatarUrl: { type: String, default: '' },
    bio: { type: String, default: '' },
    city: { type: String, default: '', index: true },
    playerRole: { type: String, enum: playerRoles, default: 'all-rounder' },
    followersCount: { type: Number, default: 0 },
    followingCount: { type: Number, default: 0 },
    profileComplete: { type: Boolean, default: false },
    isAdmin: { type: Boolean, default: false, select: false },
    tokenVersion: { type: Number, default: 0 },
    deletedAt: Date,
    preferences: {
      notifications: { type: Boolean, default: true },
      publicMatches: { type: Boolean, default: true },
    },
  },
  timestamps,
);
userSchema.index({ name: 'text', username: 'text', city: 'text' });
userSchema.index({ name: 1 });

export const User = model('User', userSchema);

const refreshSchema = new Schema(
  {
    userId: ref('User', { required: true, index: true }),
    digest: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  timestamps,
);
export const RefreshSession = model('RefreshSession', refreshSchema);

const resetSchema = new Schema(
  {
    userId: ref('User', { required: true, unique: true }),
    digest: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  timestamps,
);
export const PasswordReset = model('PasswordReset', resetSchema);

const emailVerificationSchema = new Schema(
  {
    userId: ref('User', { required: true, unique: true }),
    email: { type: String, required: true },
    digest: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  timestamps,
);
export const EmailVerification = model('EmailVerification', emailVerificationSchema);

const followSchema = new Schema(
  {
    followerId: ref('User', { required: true }),
    followingId: ref('User', { required: true }),
  },
  timestamps,
);
followSchema.index({ followerId: 1, followingId: 1 }, { unique: true });
followSchema.index({ followingId: 1, createdAt: -1 });
export const Follow = model('Follow', followSchema);
