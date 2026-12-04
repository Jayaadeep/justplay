import { Router } from 'express';
import { z } from 'zod';
import { Match, MatchPlayerStats, PlayerStats, Team, User } from '../models/index.js';
import { aggregateCareer, leaderboard, leaderInput } from '../services/stats.service.js';
import { notFound, success } from '../utils/httpError.js';
import { id, owned } from '../utils/validators.js';

export function statsRouter() {
  const router = Router();

  router.get('/players/:id', async (req, res) => {
    const userId = id.parse(req.params.id);
    if (!(await User.exists({ _id: userId, deletedAt: null })))
      notFound('We couldn’t find that player.');
    const recentFilter = {
      userId,
      countsForStats: { $ne: false },
      ...(req.userId && owned(userId, req.userId) ? {} : { isPublic: true }),
    };
    const [career, recent] = await Promise.all([
      PlayerStats.findOne({ userId }).select('matches batting bowling fielding updatedAt').lean(),
      MatchPlayerStats.find(recentFilter)
        .sort({ date: -1, _id: -1 })
        .limit(18)
        .select('matchId runs wickets date')
        .lean(),
    ]);
    success(res, { ...(career || aggregateCareer([])), recent: recent.reverse() });
  });

  router.get('/me', async (req, res) => {
    const { range } = z
      .object({ range: z.enum(['season', 'all']).default('season') })
      .parse(req.query);
    if (!req.userId) {
      return success(res, {
        matches: 0,
        runs: 0,
        wickets: 0,
        highest: '—',
        strikeRate: 0,
        best: '—',
      });
    }
    const filter = { userId: req.userId, countsForStats: { $ne: false } };
    if (range === 'season') {
      const jan1 = new Date(new Date().getFullYear(), 0, 1);
      filter.date = { $gte: jan1 };
    }
    const lines = await MatchPlayerStats.find(filter).lean();
    if (!lines.length) {
      return success(res, {
        matches: 0,
        runs: 0,
        wickets: 0,
        highest: '—',
        strikeRate: 0,
        best: '—',
      });
    }
    const agg = aggregateCareer(lines);
    success(res, {
      matches: agg.matches,
      runs: agg.batting.runs,
      wickets: agg.bowling.wickets,
      highest: agg.batting.innings
        ? agg.batting.highest + (agg.batting.highestNotOut ? '*' : '')
        : '—',
      strikeRate: Number(agg.batting.strikeRate.toFixed(1)),
      best: agg.bowling.best || '—',
    });
  });

  router.get('/teams/:id', async (req, res) => {
    const teamId = id.parse(req.params.id);
    if (!(await Team.exists({ _id: teamId }))) notFound('We couldn’t find that team.');
    const games = await Match.find({
      $or: [{ teamA: teamId }, { teamB: teamId }],
      visibility: 'public',
      status: 'completed',
    })
      .select('result')
      .lean();
    success(res, {
      played: games.length,
      wins: games.filter((item) => owned(item.result?.winner, teamId)).length,
      losses: games.filter((item) => item.result?.winner && !owned(item.result.winner, teamId))
        .length,
      ties: games.filter((item) => item.result?.type === 'tie').length,
    });
  });

  return router;
}

export function leaderboardRouter() {
  const router = Router();
  router.get('/', async (req, res) =>
    success(
      res,
      await leaderboard({
        ...leaderInput.parse(req.query),
        userId: req.userId,
        timeZone: req.get('x-time-zone'),
      }),
    ),
  );
  return router;
}
