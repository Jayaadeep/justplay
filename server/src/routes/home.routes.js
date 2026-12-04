import { Router } from 'express';
import { Match, MatchWatch } from '../models/match.model.js';
import { MatchRequest } from '../models/request.model.js';
import { User } from '../models/user.model.js';
import { fuzzyMatchName } from '../services/claim.service.js';
import { MatchPlayerStats } from '../services/stats.service.js';
import { success } from '../utils/httpError.js';
import { matchCounts, orderedLiveMatches, shortMatch, withTeams } from './matches.routes.js';

export function homeRouter() {
  const router = Router();

  router.get('/', async (req, res) => {
    const user = req.userId
      ? await User.findById(req.userId).select('name username city').lean()
      : null;
    const city = user?.city || '';
    const visibility = req.userId
      ? { $or: [{ visibility: 'public' }, { scorers: req.userId }] }
      : { visibility: 'public' };

    const [liveOrdered, counts] = await Promise.all([
      orderedLiveMatches(req.userId, city, 12),
      matchCounts(visibility, city),
    ]);

    let featuredMatch = liveOrdered[0]?.clean || null;
    let featuredMode = featuredMatch ? 'live' : 'empty';

    if (!featuredMatch && req.userId) {
      const watchedIds = await MatchWatch.find({ userId: req.userId }).distinct('matchId');
      const lastResult = await withTeams(
        Match.findOne({
          ...visibility,
          status: 'completed',
          $or: [
            { scorers: req.userId },
            { 'lineup.teamA.userId': req.userId },
            { 'lineup.teamB.userId': req.userId },
            { _id: { $in: watchedIds } },
          ],
        }),
      )
        .select(shortMatch + ' scorers')
        .sort({ completedAt: -1, updatedAt: -1 })
        .lean();
      if (lastResult) {
        featuredMatch = { ...lastResult, canScore: false };
        featuredMode = 'result';
      }
    }

    let attention = null;
    let pendingRequestsCount = 0;
    let claimSuggestionsCount = 0;

    if (req.userId) {
      const scoredIds = await Match.find({ scorers: req.userId }).distinct('_id');
      const [liveScoring, pendingCount, nextMatch, guestCandidateCount] = await Promise.all([
        withTeams(
          Match.findOne({
            scorers: req.userId,
            status: { $in: ['live', 'innings-break'] },
          }),
        )
          .select(shortMatch)
          .sort({ updatedAt: -1 })
          .lean(),
        scoredIds.length
          ? MatchRequest.countDocuments({ matchId: { $in: scoredIds }, status: 'pending' })
          : Promise.resolve(0),
        withTeams(
          Match.findOne({
            ...visibility,
            status: 'upcoming',
            scheduledAt: { $gte: new Date(), $lte: new Date(Date.now() + 7 * 86400000) },
            $or: [
              { scorers: req.userId },
              { 'lineup.teamA.userId': req.userId },
              { 'lineup.teamB.userId': req.userId },
            ],
          }),
        )
          .select(shortMatch)
          .sort({ scheduledAt: 1 })
          .lean(),
        MatchPlayerStats.find({
          isGuest: true,
          isPublic: true,
        })
          .sort({ date: -1 })
          .limit(80)
          .select('playerName')
          .lean(),
      ]);

      pendingRequestsCount = pendingCount;
      claimSuggestionsCount = (guestCandidateCount || []).filter((row) =>
        fuzzyMatchName(row.playerName, user?.name || ''),
      ).length;
      if (liveScoring) {
        attention = {
          kind: 'resume',
          match: liveScoring,
        };
      } else if (pendingCount > 0) {
        attention = {
          kind: 'requests',
          count: pendingCount,
        };
      } else if (nextMatch) {
        attention = {
          kind: 'upcoming',
          match: nextMatch,
        };
      }
    }

    success(res, {
      attention,
      featured: featuredMatch ? { mode: featuredMode, id: featuredMatch._id } : null,
      liveTicker: liveOrdered.map((x) => x.clean),
      counts,
      pendingRequestsCount,
      claimSuggestionsCount,
    });
  });

  return router;
}
