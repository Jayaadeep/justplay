import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { config } from './config.js';
import { id, notFound, owned, paging, success } from './http.js';
import { Match, Team } from './matchModels.js';
import { model, ref, Schema, timestamps, User } from './models.js';

const line = new Schema({
  matchId: ref('Match', { required: true }),
  userId: ref('User'),
  playerId: { type: String, required: true },
  playerName: { type: String, default: '' },
  isGuest: { type: Boolean, default: false },
  isPublic: { type: Boolean, default: true, index: true },
  oversPerInnings: { type: Number, default: 0 },
  minRegisteredPerSide: { type: Number, default: 0 },
  teamName: { type: String, default: '' },
  teamShortName: { type: String, default: '' },
  tournamentId: ref('Tournament'),
  countsForStats: { type: Boolean, default: true },
  date: Date,
  city: String,
  batted: Boolean,
  runs: Number,
  balls: Number,
  fours: Number,
  sixes: Number,
  outs: Number,
  bowled: Boolean,
  legalBalls: Number,
  runsConceded: Number,
  wickets: Number,
  maidens: Number,
  catches: Number,
  stumpings: Number,
  runOuts: Number,
});
line.index({ matchId: 1, playerId: 1 }, { unique: true });
line.index({ userId: 1, date: -1 });
line.index({ tournamentId: 1, date: -1 });
line.index({ city: 1, date: -1 });
line.index({ isGuest: 1, playerName: 1 });
export const MatchPlayerStats = model('MatchPlayerStats', line);

export const PlayerStats = model(
  'PlayerStats',
  new Schema(
    {
      userId: ref('User', { required: true, unique: true }),
      matches: Number,
      batting: Schema.Types.Mixed,
      bowling: Schema.Types.Mixed,
      fielding: Schema.Types.Mixed,
    },
    timestamps,
  ),
);

function blankLine(player, teamInfo) {
  return {
    playerId: String(player.playerId),
    ...(player.userId ? { userId: player.userId } : {}),
    playerName: player.name || 'Player',
    isGuest: !player.userId,
    teamName: teamInfo?.name || '',
    teamShortName: teamInfo?.shortName || '',
    batted: false,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    outs: 0,
    bowled: false,
    legalBalls: 0,
    runsConceded: 0,
    wickets: 0,
    maidens: 0,
    catches: 0,
    stumpings: 0,
    runOuts: 0,
  };
}

export function perMatchLines(match, game, teamMeta = {}) {
  if (
    game.status !== 'completed' ||
    match.countsForStats === false ||
    !game.innings.some((inning) => inning.deliveries.length)
  )
    return [];

  const entries = [
    ...(match.lineup?.teamA || []).map((p) => [p, teamMeta.teamA]),
    ...(match.lineup?.teamB || []).map((p) => [p, teamMeta.teamB]),
  ];
  const byId = new Map(
    entries.map(([person, tInfo]) => [String(person.playerId), blankLine(person, tInfo)]),
  );

  for (const inning of game.innings.filter((item) => !item.isSuperOver)) {
    for (const [playerId, row] of byId) {
      const batter = inning.batting[playerId];
      if (batter && batter.status !== 'waiting') {
        row.batted = true;
        for (const key of ['runs', 'balls', 'fours', 'sixes']) row[key] += batter[key];
        row.outs += Number(batter.status === 'out');
      }
      const bowler = inning.bowling[playerId];
      if (bowler) {
        row.bowled = true;
        row.runsConceded += bowler.runs;
        for (const key of ['legalBalls', 'wickets', 'maidens']) row[key] += bowler[key];
      }
      const fielding = inning.fielding[playerId];
      if (fielding)
        for (const key of ['catches', 'stumpings', 'runOuts']) row[key] += fielding[key];
    }
  }
  const regA = (match.lineup?.teamA || []).filter((p) => Boolean(p.userId)).length;
  const regB = (match.lineup?.teamB || []).filter((p) => Boolean(p.userId)).length;
  const minRegisteredPerSide = Math.min(regA, regB);
  const isPublic = match.visibility !== 'private';
  return [...byId.values()].map((record) => ({
    ...record,
    isPublic,
    oversPerInnings: Number(match.oversPerInnings || 0),
    minRegisteredPerSide,
    countsForStats: match.countsForStats !== false,
    date: match.completedAt || new Date(),
    city: (match.city || '').toLowerCase(),
    matchId: match._id,
    tournamentId: match.tournamentId,
  }));
}

export function aggregateCareer(lines) {
  const sum = (key) => lines.reduce((total, item) => total + Number(item[key] || 0), 0);
  const peak = lines
    .filter((row) => row.bowled)
    .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0];
  const runs = sum('runs');
  const outs = sum('outs');
  const balls = sum('balls');
  const delivered = sum('legalBalls');
  const conceded = sum('runsConceded');
  const highestRow = lines.reduce(
    (best, row) => {
      if (!row.batted) return best;
      if (
        row.runs > best.runs ||
        (row.runs === best.runs && row.outs === 0 && best.notOut === false)
      ) {
        return { runs: row.runs, notOut: row.outs === 0 };
      }
      return best;
    },
    { runs: 0, notOut: false },
  );
  return {
    matches: lines.length,
    batting: {
      innings: sum('batted'),
      runs,
      balls,
      outs,
      highest: highestRow.runs,
      highestNotOut: highestRow.runs > 0 && highestRow.notOut,
      average: outs ? runs / outs : null,
      strikeRate: balls ? (100 * runs) / balls : 0,
      fifties: lines.filter((item) => item.runs >= 50 && item.runs < 100).length,
      hundreds: lines.filter((item) => item.runs >= 100).length,
      fours: sum('fours'),
      sixes: sum('sixes'),
    },
    bowling: {
      wickets: sum('wickets'),
      best: peak ? peak.wickets + '/' + peak.runsConceded : null,
      bestWickets: peak?.wickets || 0,
      legalBalls: delivered,
      runs: conceded,
      economy: delivered ? (6 * conceded) / delivered : 0,
      maidens: sum('maidens'),
    },
    fielding: { catches: sum('catches'), stumpings: sum('stumpings'), runOuts: sum('runOuts') },
  };
}

export async function refreshMatchStats(match, game, session) {
  const previous = await MatchPlayerStats.find({ matchId: match._id, userId: { $ne: null } })
    .distinct('userId')
    .session(session);
  let teamMeta = {};
  const tIds = [match.teamA?._id || match.teamA, match.teamB?._id || match.teamB].filter(Boolean);
  if (tIds.length === 2) {
    const teams = await Team.find({ _id: { $in: tIds } })
      .select('name shortName')
      .session(session || null)
      .lean();
    teamMeta = {
      teamA: teams.find((t) => owned(t._id, tIds[0])),
      teamB: teams.find((t) => owned(t._id, tIds[1])),
    };
  }
  const latest = perMatchLines(match, game, teamMeta);
  if (
    !previous.length &&
    !latest.length &&
    !(await MatchPlayerStats.exists({ matchId: match._id }).session(session))
  )
    return;
  await MatchPlayerStats.deleteMany({ matchId: match._id }, { session });
  if (latest.length) await MatchPlayerStats.insertMany(latest, { session });
  const playerIds = [
    ...new Set(
      [...previous, ...latest.filter((i) => i.userId).map((item) => item.userId)].map(String),
    ),
  ];
  if (!playerIds.length) return;
  const history = await MatchPlayerStats.find({
    userId: { $in: playerIds },
    countsForStats: { $ne: false },
  })
    .session(session)
    .lean();
  const byUser = new Map(playerIds.map((playerId) => [playerId, []]));
  for (const row of history) byUser.get(String(row.userId)).push(row);
  await PlayerStats.bulkWrite(
    playerIds.map((userId) => ({
      updateOne: {
        filter: { userId },
        update: { $set: aggregateCareer(byUser.get(userId)) },
        upsert: true,
      },
    })),
    { session },
  );
}

function safeTimeZone(tz) {
  if (!tz) return 'Asia/Kolkata';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    return 'Asia/Kolkata';
  }
}

function zonedMidnightUtc(year, month, day, timeZone) {
  const approx = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .formatToParts(approx)
    .reduce((acc, p) => {
      if (p.type !== 'literal') acc[p.type] = Number(p.value);
      return acc;
    }, {});
  const seenUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour === 24 ? 0 : parts.hour,
    parts.minute,
    parts.second,
  );
  const offsetMs = seenUtc - approx.getTime();
  return new Date(approx.getTime() - offsetMs);
}

export function periodStart(period, rawTimeZone) {
  if (period !== 'week' && period !== 'month') return null;
  const tz = safeTimeZone(rawTimeZone);
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .formatToParts(now)
    .reduce((acc, p) => {
      if (p.type !== 'literal') acc[p.type] = p.value;
      return acc;
    }, {});
  const y = Number(parts.year);
  const m = Number(parts.month);
  const d = Number(parts.day);
  if (period === 'month') {
    return zonedMidnightUtc(y, m, 1, tz);
  }
  const weekdays = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  const diff = weekdays[parts.weekday] ?? 0;
  const target = new Date(Date.UTC(y, m - 1, d - diff));
  return zonedMidnightUtc(
    target.getUTCFullYear(),
    target.getUTCMonth() + 1,
    target.getUTCDate(),
    tz,
  );
}

export const leaderInput = z.object({
  stat: z.enum(['runs', 'wickets', 'sixes']).optional(),
  period: z.enum(['week', 'month', 'all']).default('all'),
  scope: z.enum(['near', 'all']).optional(),
  city: z.string().trim().max(80).optional(),
  tournamentId: id.optional(),
  autoFallback: z.enum(['true', 'false']).optional(),
  ...paging,
});

async function runLeaderboardQuery({
  field,
  period,
  city,
  tournamentId,
  skip,
  limit,
  userId,
  timeZone,
}) {
  const filter = { countsForStats: { $ne: false } };
  if (city) filter.city = city.toLowerCase();
  if (tournamentId) {
    filter.tournamentId = new mongoose.Types.ObjectId(tournamentId);
  } else {
    filter.isPublic = true;
    filter.oversPerInnings = { $gte: config.leaderboardMinOvers };
    if (config.leaderboardMinRegisteredPerSide > 0) {
      filter.minRegisteredPerSide = { $gte: config.leaderboardMinRegisteredPerSide };
    }
  }
  const start = periodStart(period, timeZone);
  if (start) filter.date = { $gte: start };

  const sortStage =
    field === 'wickets'
      ? { value: -1, economy: 1, runsConceded: 1, firstDate: 1, _id: 1 }
      : { value: -1, strikeRate: -1, innings: 1, firstDate: 1, _id: 1 };

  const groupStages = [
    { $match: filter },
    {
      $group: {
        _id: {
          $cond: [
            { $ifNull: ['$userId', false] },
            { $concat: ['u:', { $toString: '$userId' }] },
            { $concat: ['g:', '$playerId'] },
          ],
        },
        userId: { $first: '$userId' },
        playerName: { $first: '$playerName' },
        isGuest: { $first: '$isGuest' },
        teamShortName: { $last: '$teamShortName' },
        teamName: { $last: '$teamName' },
        value: { $sum: '$' + field },
        runs: { $sum: '$runs' },
        balls: { $sum: '$balls' },
        innings: { $sum: { $cond: ['$batted', 1, 0] } },
        runsConceded: { $sum: '$runsConceded' },
        legalBalls: { $sum: '$legalBalls' },
        matches: { $sum: 1 },
        firstDate: { $min: '$date' },
      },
    },
    { $match: { value: { $gt: 0 } } },
    {
      $addFields: {
        strikeRate: {
          $cond: [
            { $gt: ['$balls', 0] },
            { $divide: [{ $multiply: [100, '$runs'] }, '$balls'] },
            0,
          ],
        },
        economy: {
          $cond: [
            { $gt: ['$legalBalls', 0] },
            { $divide: [{ $multiply: [6, '$runsConceded'] }, '$legalBalls'] },
            9999,
          ],
        },
      },
    },
  ];

  const activeUserStages = [
    {
      $lookup: {
        from: 'users',
        localField: 'userId',
        foreignField: '_id',
        pipeline: [
          { $match: { deletedAt: null } },
          { $project: { name: 1, username: 1, avatarUrl: 1, city: 1 } },
        ],
        as: 'account',
      },
    },
    {
      $addFields: {
        userObj: { $arrayElemAt: ['$account', 0] },
      },
    },
    {
      $match: {
        $or: [{ isGuest: true }, { userObj: { $ne: null } }],
      },
    },
  ];

  const [pageRows, myUser, myAgg] = await Promise.all([
    MatchPlayerStats.aggregate([
      ...groupStages,
      { $sort: sortStage },
      ...activeUserStages,
      { $skip: skip },
      { $limit: limit + 1 },
    ]),
    userId
      ? User.findOne({ _id: userId, deletedAt: null }).select('name username avatarUrl city').lean()
      : Promise.resolve(null),
    userId
      ? MatchPlayerStats.aggregate([
          { $match: { ...filter, userId: new mongoose.Types.ObjectId(userId) } },
          ...groupStages.slice(1),
        ])
      : Promise.resolve([]),
  ]);

  const rows = pageRows.slice(0, limit);
  const formatted = rows.map((row, idx) => ({
    _id: row.userObj?._id || row._id,
    rank: skip + idx + 1,
    value: row.value,
    matches: row.matches,
    isGuest: Boolean(row.isGuest),
    teamShortName: row.teamShortName || '',
    teamName: row.teamName || '',
    user: row.userObj || {
      _id: null,
      name: row.playerName || 'Guest',
      username: null,
      city: '',
      isGuest: true,
    },
  }));

  let me = null;
  if (myUser) {
    const myRow = myAgg[0];
    if (!myRow) {
      me = { rank: null, value: 0, matches: 0, user: myUser };
    } else {
      const uidStr = 'u:' + String(userId);
      const pageIdx = rows.findIndex((row) => row._id === uidStr);
      let rank = pageIdx >= 0 ? skip + pageIdx + 1 : null;
      if (rank === null) {
        const aheadFilter =
          field === 'wickets'
            ? {
                $or: [
                  { value: { $gt: myRow.value } },
                  { value: myRow.value, economy: { $lt: myRow.economy } },
                  {
                    value: myRow.value,
                    economy: myRow.economy,
                    runsConceded: { $lt: myRow.runsConceded },
                  },
                  {
                    value: myRow.value,
                    economy: myRow.economy,
                    runsConceded: myRow.runsConceded,
                    firstDate: { $lt: myRow.firstDate },
                  },
                  {
                    value: myRow.value,
                    economy: myRow.economy,
                    runsConceded: myRow.runsConceded,
                    firstDate: myRow.firstDate,
                    _id: { $lt: myRow._id },
                  },
                ],
              }
            : {
                $or: [
                  { value: { $gt: myRow.value } },
                  { value: myRow.value, strikeRate: { $gt: myRow.strikeRate } },
                  {
                    value: myRow.value,
                    strikeRate: myRow.strikeRate,
                    innings: { $lt: myRow.innings },
                  },
                  {
                    value: myRow.value,
                    strikeRate: myRow.strikeRate,
                    innings: myRow.innings,
                    firstDate: { $lt: myRow.firstDate },
                  },
                  {
                    value: myRow.value,
                    strikeRate: myRow.strikeRate,
                    innings: myRow.innings,
                    firstDate: myRow.firstDate,
                    _id: { $lt: myRow._id },
                  },
                ],
              };
        const ahead = await MatchPlayerStats.aggregate([
          ...groupStages,
          { $match: aheadFilter },
          ...activeUserStages,
          { $count: 'count' },
        ]);
        rank = (ahead[0]?.count || 0) + 1;
      }
      me = {
        rank,
        value: myRow.value,
        matches: myRow.matches,
        user: myUser,
      };
    }
  }

  return {
    items: formatted,
    hasMore: pageRows.length > limit,
    me,
    actualPeriod: period,
  };
}

export async function leaderboard(options) {
  const field = options.stat || 'runs';
  const period = options.period || 'all';
  if (options.scope === 'near' && !options.city?.trim()) {
    return { items: [], hasMore: false, me: null, actualPeriod: period };
  }
  const city = options.scope === 'all' ? undefined : options.city;
  let result = await runLeaderboardQuery({ ...options, field, city, period });
  if (options.autoFallback === 'true' && !result.items.length && period === 'week') {
    const monthRes = await runLeaderboardQuery({ ...options, field, city, period: 'month' });
    if (monthRes.items.length) return monthRes;
    const allRes = await runLeaderboardQuery({ ...options, field, city, period: 'all' });
    if (allRes.items.length) return allRes;
  }
  return result;
}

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
