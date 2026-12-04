import { Match, MatchWatch } from '../models/match.model.js';
import { Notification } from '../models/notification.model.js';
import { User } from '../models/user.model.js';
import { publicFields } from '../routes/users.routes.js';
import { owned } from '../utils/validators.js';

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
