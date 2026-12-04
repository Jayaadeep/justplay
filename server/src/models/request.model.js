import { model, ref, Schema, timestamps } from './user.model.js';

const matchRequestSchema = new Schema(
  {
    matchId: ref('Match', { required: true, index: true }),
    userId: ref('User', { required: true, index: true }),
    type: { type: String, enum: ['player', 'coscorer', 'claim'], required: true },
    teamId: ref('Team'),
    targetPlayerId: String,
    guestName: String,
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    resolvedBy: ref('User'),
    resolvedAt: Date,
  },
  timestamps,
);
matchRequestSchema.index({ matchId: 1, userId: 1, type: 1, status: 1 });
export const MatchRequest = model('MatchRequest', matchRequestSchema);

const guestDismissalSchema = new Schema(
  {
    userId: ref('User', { required: true }),
    matchId: ref('Match', { required: true }),
    playerId: { type: String, required: true },
  },
  timestamps,
);
guestDismissalSchema.index({ userId: 1, matchId: 1, playerId: 1 }, { unique: true });
export const GuestDismissal = model('GuestDismissal', guestDismissalSchema);
