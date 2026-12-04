import { model, ref, Schema, timestamps } from './user.model.js';

const rosterPlayer = new Schema({
  userId: ref('User'),
  guestName: String,
  role: String,
});

const teamSchema = new Schema(
  {
    name: { type: String, required: true },
    shortName: { type: String, required: true },
    logoUrl: { type: String, default: '' },
    city: { type: String, required: true, index: true },
    inviteCode: { type: String, unique: true, sparse: true },
    createdBy: ref('User', { required: true, index: true }),
    players: { type: [rosterPlayer], default: [] },
  },
  timestamps,
);
teamSchema.index({ 'players.userId': 1 });
teamSchema.index({ name: 1, _id: 1 });
teamSchema.index({ shortName: 1 });
teamSchema.index({ name: 'text', shortName: 'text', city: 'text' });

export const Team = model('Team', teamSchema);
