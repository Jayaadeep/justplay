import { model, ref, Schema, timestamps } from './models.js';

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

const lineupPlayer = new Schema(
  {
    playerId: { type: String, required: true },
    userId: ref('User'),
    name: { type: String, required: true },
    avatarUrl: String,
    role: String,
  },
  { _id: false },
);

const matchSchema = new Schema(
  {
    title: String,
    code: { type: String, unique: true, sparse: true, index: true },
    scorerCode: { type: String, unique: true, sparse: true },
    type: { type: String, enum: ['local', 'international'], default: 'local' },
    countsForStats: { type: Boolean, default: true },
    ballsPerOver: { type: Number, default: 6 },
    followersCount: { type: Number, default: 0 },
    teamA: ref('Team', { required: true }),
    teamB: ref('Team', { required: true }),
    scheduledAt: { type: Date, required: true },
    venue: { type: String, required: true },
    coordinates: { latitude: Number, longitude: Number },
    city: { type: String, required: true },
    umpires: String,
    oversPerInnings: { type: Number, required: true },
    playersPerSide: { type: Number, required: true },
    maxOversPerBowler: { type: Number, required: true },
    singleBatting: { type: Boolean, default: false },
    ballType: { type: String, enum: ['tennis', 'leather', 'other'], required: true },
    visibility: { type: String, enum: ['public', 'private'], required: true },
    shareToken: { type: String, sparse: true, unique: true, select: false },
    toss: { wonBy: ref('Team'), decision: { type: String, enum: ['bat', 'bowl'] } },
    lineup: {
      teamA: [lineupPlayer],
      teamB: [lineupPlayer],
      opener: String,
      nonStriker: String,
      bowler: String,
      keeper: String,
    },
    scorers: [ref('User')],
    status: {
      type: String,
      enum: ['upcoming', 'live', 'innings-break', 'completed', 'abandoned'],
      default: 'upcoming',
    },
    innings: { type: [Schema.Types.Mixed], default: [] },
    result: Schema.Types.Mixed,
    playerOfMatch: String,
    tournamentId: ref('Tournament', { index: true }),
    createdBy: ref('User', { required: true }),
    revision: { type: Number, default: 0 },
    reminded30m: { type: Boolean, default: false },
    completedAt: Date,
  },
  timestamps,
);
matchSchema.index({ visibility: 1, status: 1, scheduledAt: -1, _id: -1 });
matchSchema.index({ scorers: 1, status: 1 });
matchSchema.index({ city: 1, status: 1, scheduledAt: -1 });
matchSchema.index({ teamA: 1, scheduledAt: -1 });
matchSchema.index({ teamB: 1, scheduledAt: -1 });
matchSchema.index({ 'lineup.teamA.userId': 1 });
matchSchema.index({ 'lineup.teamB.userId': 1 });
matchSchema.index({ title: 1 });
matchSchema.index({ venue: 1 });
matchSchema.index({ title: 'text', venue: 'text', city: 'text' });
export const Match = model('Match', matchSchema);

const matchWatchSchema = new Schema(
  {
    matchId: ref('Match', { required: true }),
    userId: ref('User', { required: true }),
    notifiedAt: Date,
    reminded30m: { type: Boolean, default: false },
  },
  timestamps,
);
matchWatchSchema.index({ matchId: 1, userId: 1 }, { unique: true });
matchWatchSchema.index({ userId: 1, createdAt: -1 });
export const MatchWatch = model('MatchWatch', matchWatchSchema);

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

const ballEventSchema = new Schema(
  {
    matchId: ref('Match', { required: true }),
    inningsNumber: { type: Number, required: true },
    sequence: { type: Number, required: true },
    clientEventId: { type: String, required: true, unique: true },
    scorerId: ref('User', { required: true }),
    deviceId: String,
    active: { type: Boolean, default: true },
    action: { type: Schema.Types.Mixed, required: true },
    overNumber: Number,
    ballInOver: Number,
    legal: Boolean,
    batterId: String,
    nonStrikerId: String,
    bowlerId: String,
    keeperId: String,
    runsOffBat: Number,
    extraType: String,
    extraRuns: Number,
    noBallRunsAs: String,
    isWicket: Boolean,
    dismissalType: String,
    dismissedPlayerId: String,
    fielderId: String,
    isFreeHit: Boolean,
    commentary: String,
  },
  timestamps,
);
ballEventSchema.index({ matchId: 1, sequence: 1 }, { unique: true });
ballEventSchema.index({ matchId: 1, inningsNumber: 1, sequence: 1 });
export const BallEvent = model('BallEvent', ballEventSchema);
