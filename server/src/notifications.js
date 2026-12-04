import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from './auth.js';
import { id, owned, paging, success } from './http.js';
import { Match, MatchWatch } from './matchModels.js';
import { model, ref, Schema, timestamps, User } from './models.js';
import { publicFields } from './users.js';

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
export const Notification = model('Notification', notificationSchema);

export async function createNotification(app, userId, actorId, type, extra = {}) {
  if (!userId || !actorId || owned(userId, actorId)) return null;
  const recipient = await User.findOne({ _id: userId, deletedAt: null })
    .select('preferences.notifications')
    .lean();
  if (!recipient || recipient.preferences?.notifications === false) return null;
  const created = await Notification.create({ userId, actorId, type, ...extra });
  const populated = await Notification.findById(created._id)
    .populate('actorId', publicFields)
    .lean();
  app.locals.broadcast?.notify(String(userId), populated);
  return populated;
}

async function generateUpcomingReminders(app, userId) {
  const now = new Date();
  const soon = new Date(now.getTime() + 30 * 60000);
  const watches = await MatchWatch.find({ userId, reminded30m: { $ne: true } })
    .select('matchId')
    .lean();
  const watchedIds = watches.map((w) => w.matchId);
  const involved = await Match.find({
    status: 'upcoming',
    scheduledAt: { $gte: now, $lte: soon },
    $or: [
      { _id: { $in: watchedIds } },
      { 'lineup.teamA.userId': userId },
      { 'lineup.teamB.userId': userId },
    ],
  })
    .select('_id title teamA teamB createdBy scheduledAt')
    .populate('teamA teamB', 'shortName name')
    .lean();
  for (const match of involved) {
    const exists = await Notification.exists({
      userId,
      matchId: match._id,
      type: 'match_reminder',
    });
    if (!exists) {
      const label = match.title || `${match.teamA?.shortName} vs ${match.teamB?.shortName}`;
      await Notification.create({
        userId,
        actorId: match.createdBy || userId,
        type: 'match_reminder',
        matchId: match._id,
        message: `${label} starts within 30 minutes`,
        link: '/match/' + match._id,
      });
    }
    await MatchWatch.updateOne({ userId, matchId: match._id }, { $set: { reminded30m: true } });
  }
}

export function notificationsRouter() {
  const router = Router();
  router.get('/', requireAuth, async (req, res) => {
    const { skip, limit } = z.object(paging).parse(req.query);
    await generateUpcomingReminders(req.app, req.userId).catch(() => {});
    const [items, unreadCount] = await Promise.all([
      Notification.find({ userId: req.userId })
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .populate('actorId', publicFields)
        .lean(),
      Notification.countDocuments({ userId: req.userId, read: false }),
    ]);
    success(res, { items, unreadCount });
  });

  router.post('/read', requireAuth, async (req, res) => {
    const body = z.object({ id: id.optional() }).parse(req.body || {});
    const filter = { userId: req.userId, read: false, ...(body.id ? { _id: body.id } : {}) };
    await Notification.updateMany(filter, { $set: { read: true } });
    const unreadCount = await Notification.countDocuments({ userId: req.userId, read: false });
    success(res, { unreadCount });
  });
  return router;
}
