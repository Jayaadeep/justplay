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
notificationSchema.index({ userId: 1, actorId: 1, type: 1, createdAt: -1 });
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

export async function dispatchUpcomingReminders(app) {
  const now = new Date();
  const soon = new Date(now.getTime() + 30 * 60000);
  const candidates = await Match.find({
    status: 'upcoming',
    reminded30m: { $ne: true },
    scheduledAt: { $gte: now, $lte: soon },
  })
    .select('_id')
    .lean();

  for (const candidate of candidates) {
    // Atomic claim prevents duplicate reminders across multi-instance deployments.
    const match = await Match.findOneAndUpdate(
      { _id: candidate._id, status: 'upcoming', reminded30m: { $ne: true } },
      { $set: { reminded30m: true } },
      { new: true },
    )
      .select('title teamA teamB createdBy lineup')
      .populate('teamA teamB', 'shortName name')
      .lean();
    if (!match) continue;

    const watchers = await MatchWatch.find({
      matchId: match._id,
      reminded30m: { $ne: true },
    }).distinct('userId');
    await MatchWatch.updateMany({ matchId: match._id }, { $set: { reminded30m: true } });

    const lineupUsers = [...(match.lineup?.teamA || []), ...(match.lineup?.teamB || [])]
      .map((p) => p.userId)
      .filter(Boolean);
    const recipients = [...new Set([...watchers, ...lineupUsers].map(String))];
    const label = match.title || `${match.teamA?.shortName} vs ${match.teamB?.shortName}`;

    await Promise.allSettled(
      recipients.map((uid) =>
        createNotification(app, uid, match.createdBy || uid, 'match_reminder', {
          matchId: match._id,
          message: `${label} starts within 30 minutes`,
          link: '/match/' + match._id,
        }),
      ),
    );
  }
}

export function startReminderJob(app, { intervalMs = 60 * 1000 } = {}) {
  const timer = setInterval(() => {
    dispatchUpcomingReminders(app).catch((err) => console.error('Reminder job failed:', err));
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

export function notificationsRouter() {
  const router = Router();
  router.get('/', requireAuth, async (req, res) => {
    const { skip, limit } = z.object(paging).parse(req.query);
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
