import { model, ref, Schema, timestamps } from './user.model.js';

const notificationSchema = new Schema(
  {
    userId: ref('User', { required: true, index: true }),
    actorId: ref('User', { required: true }),
    type: {
      type: String,
      enum: [
        'follow',
        'like',
        'comment',
        'match',
        'join_request',
        'claim_request',
        'request_approved',
        'request_rejected',
        'match_start',
        'match_wicket',
        'match_milestone',
        'match_finish',
        'match_reminder',
        'tournament_fixtures',
      ],
      required: true,
    },
    momentId: ref('Moment'),
    matchId: ref('Match'),
    tournamentId: ref('Tournament'),
    message: { type: String, default: '' },
    link: { type: String, default: '' },
    read: { type: Boolean, default: false },
  },
  timestamps,
);
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, read: 1 });
notificationSchema.index({ userId: 1, actorId: 1, type: 1, createdAt: -1 });

export const Notification = model('Notification', notificationSchema);
