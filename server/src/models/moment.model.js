import { momentCategories } from '@just-play/cricket';
import { model, ref, Schema, timestamps } from './user.model.js';

const momentSchema = new Schema(
  {
    userId: ref('User', { required: true, index: true }),
    matchId: ref('Match', { index: true }),
    matchVisibility: { type: String, enum: ['public', 'private'], default: 'public', index: true },
    isHidden: { type: Boolean, default: false, index: true },
    cloudinaryPublicId: { type: String, default: '' },
    caption: { type: String, default: '' },
    category: { type: String, enum: momentCategories, default: 'other', index: true },
    videoUrl: { type: String, required: true },
    thumbnailUrl: { type: String, default: '' },
    overNumber: Number,
    ballInOver: Number,
    duration: Number,
    players: { type: [String], default: [] },
    viewsCount: { type: Number, default: 0 },
    likesCount: { type: Number, default: 0 },
    commentsCount: { type: Number, default: 0 },
    savesCount: { type: Number, default: 0 },
  },
  timestamps,
);
momentSchema.index({ createdAt: -1, _id: -1 });
momentSchema.index({ viewsCount: -1, createdAt: -1 });
export const Moment = model('Moment', momentSchema);

const likeSchema = new Schema(
  {
    momentId: ref('Moment', { required: true }),
    userId: ref('User', { required: true }),
  },
  timestamps,
);
likeSchema.index({ momentId: 1, userId: 1 }, { unique: true });
export const MomentLike = model('MomentLike', likeSchema);

const saveSchema = new Schema(
  {
    momentId: ref('Moment', { required: true }),
    userId: ref('User', { required: true }),
  },
  timestamps,
);
saveSchema.index({ momentId: 1, userId: 1 }, { unique: true });
export const MomentSave = model('MomentSave', saveSchema);

const commentSchema = new Schema(
  {
    momentId: ref('Moment', { required: true, index: true }),
    userId: ref('User', { required: true }),
    text: { type: String, required: true },
  },
  timestamps,
);
commentSchema.index({ momentId: 1, createdAt: -1 });
export const MomentComment = model('MomentComment', commentSchema);

const reportSchema = new Schema(
  {
    momentId: ref('Moment', { required: true }),
    userId: ref('User', { required: true }),
    reason: { type: String, required: true },
  },
  timestamps,
);
reportSchema.index({ momentId: 1, userId: 1 }, { unique: true });
export const MomentReport = model('MomentReport', reportSchema);

const viewSchema = new Schema({
  momentId: ref('Moment', { required: true }),
  viewerKey: { type: String, required: true },
  createdAt: { type: Date, default: Date.now, expires: 3600 },
});
viewSchema.index({ momentId: 1, viewerKey: 1 }, { unique: true });
export const MomentView = model('MomentView', viewSchema);

const uploadedMediaSchema = new Schema({
  url: { type: String, required: true, unique: true },
  publicId: String,
  userId: ref('User', { required: true }),
  kind: { type: String, enum: ['image', 'video'], required: true },
  duration: Number,
  createdAt: { type: Date, default: Date.now, expires: 86400 },
});
export const UploadedMedia = model('UploadedMedia', uploadedMediaSchema);
