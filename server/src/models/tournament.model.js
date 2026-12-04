import { model, ref, Schema, timestamps } from './user.model.js';

const tournamentSchema = new Schema(
  {
    name: { type: String, required: true },
    format: { type: String, enum: ['league', 'knockout'], required: true },
    city: { type: String, default: '' },
    startDate: Date,
    endDate: Date,
    registrationOpen: { type: Boolean, default: true },
    teams: [ref('Team')],
    matches: [ref('Match')],
    createdBy: ref('User', { required: true, index: true }),
  },
  timestamps,
);
tournamentSchema.index({ name: 1, _id: 1 });
tournamentSchema.index({ teams: 1 });
tournamentSchema.index({ city: 1 });
tournamentSchema.index({ name: 'text', city: 'text' });

export const Tournament = model('Tournament', tournamentSchema);
