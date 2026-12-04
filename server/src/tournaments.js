import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from './auth.js';
import {
  forbidden,
  HttpError,
  id,
  indexedSearchIds,
  notFound,
  owned,
  paging,
  regexLiteral,
  success,
  text,
  transact,
} from './http.js';
import { Match, Team } from './matchModels.js';
import { model, ref, Schema, timestamps, User } from './models.js';
import { leaderboard, leaderInput, MatchPlayerStats } from './stats.js';
import { teamIdentity } from './teams.js';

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

const input = z.object({
  name: text(100, 2),
  format: z.enum(['league', 'knockout']),
  city: text(80).optional(),
  startDate: z.iso
    .datetime({ offset: true })
    .transform((v) => new Date(v))
    .optional(),
  endDate: z.iso
    .datetime({ offset: true })
    .transform((v) => new Date(v))
    .optional(),
  registrationOpen: z.boolean().optional(),
  teams: z
    .array(id)
    .min(2)
    .max(32)
    .refine((value) => new Set(value).size === value.length, 'Choose different teams.'),
});

async function findTournament(tournamentId, session) {
  const tournament = await Tournament.findById(id.parse(tournamentId))
    .populate('teams', teamIdentity)
    .session(session || null)
    .lean();
  if (!tournament) notFound('We couldn’t find that tournament.');
  return tournament;
}

function checkOwner(tournament, userId) {
  if (!owned(tournament.createdBy, userId))
    forbidden('Only the tournament organizer can make changes.');
}

async function validTeams(teams, session) {
  if (
    (await Team.countDocuments({ _id: { $in: teams } }).session(session || null)) !== teams.length
  ) {
    throw new HttpError(422, 'Choose teams that still exist.');
  }
}

export async function attachTournament(tournamentId, match, session) {
  const tournament = await findTournament(tournamentId, session);
  checkOwner(tournament, match.createdBy);
  if (
    ![match.teamA, match.teamB].every((entry) =>
      tournament.teams.some((team) => owned(team._id, entry)),
    )
  ) {
    throw new HttpError(422, 'Both teams must be in the tournament.');
  }
  return tournament._id;
}

export function recordTournamentMatch(tournamentId, matchId, session) {
  return Tournament.updateOne(
    { _id: tournamentId },
    { $addToSet: { matches: matchId } },
    { session },
  );
}

export function pointsTable(teams, games) {
  const rows = new Map(
    teams.map((team) => [
      String(team._id),
      {
        team,
        played: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        noResults: 0,
        points: 0,
        netRunRate: 0,
        for: 0,
        against: 0,
        ballsFor: 0,
        ballsAgainst: 0,
      },
    ]),
  );
  for (const game of games) {
    const sides = [rows.get(String(game.teamA)), rows.get(String(game.teamB))];
    if (sides.some((item) => !item) || !game.result) continue;
    for (const side of sides) {
      side.played += 1;
      if (owned(game.result.winner, side.team._id)) {
        side.wins += 1;
        side.points += 2;
      } else if (game.result.winner) side.losses += 1;
      else if (game.result.type === 'tie') {
        side.ties += 1;
        side.points += 1;
      } else {
        side.noResults += 1;
        side.points += 1;
      }
    }
    if (['abandoned', 'no-result'].includes(game.result.type)) continue;
    for (const inning of game.innings.filter((item) => !item.isSuperOver)) {
      const batting = rows.get(inning.battingTeam);
      const bowling = sides.find((side) => side !== batting);
      if (!batting || !bowling) continue;
      const bpo = Number(game.ballsPerOver || 6);
      const isAllOut =
        inning.endReason === 'all-out' ||
        inning.wickets >= (game.singleBatting ? game.playersPerSide : game.playersPerSide - 1);
      const balls = isAllOut ? game.oversPerInnings * bpo : inning.legalBalls;
      batting.for += inning.runs;
      batting.ballsFor += balls / bpo;
      bowling.against += inning.runs;
      bowling.ballsAgainst += balls / bpo;
    }
  }
  return [...rows.values()]
    .map(({ for: runsFor, against, ballsFor, ballsAgainst, ...row }) => ({
      ...row,
      netRunRate: (ballsFor ? runsFor / ballsFor : 0) - (ballsAgainst ? against / ballsAgainst : 0),
    }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.netRunRate - a.netRunRate ||
        a.team.name.localeCompare(b.team.name),
    );
}

export function tournamentsRouter() {
  const router = Router();
  router.get('/', async (req, res) => {
    const { q, mine, near, city, skip, limit } = z
      .object({
        q: text(100).optional(),
        mine: z.enum(['true']).optional(),
        near: z.enum(['1', 'true']).optional(),
        city: text(80).optional(),
        ...paging,
      })
      .parse(req.query);
    if (mine && !req.userId) return success(res, []);
    const filter = mine ? { createdBy: req.userId } : {};
    if (q) {
      const matchedIds = await indexedSearchIds(Tournament, ['name', 'city'], q, filter);
      filter._id = { $in: matchedIds };
    }

    const userCity =
      city ||
      (near && req.userId ? (await User.findById(req.userId).select('city').lean())?.city : '') ||
      '';

    let list;
    if (near && userCity) {
      const cityPattern = new RegExp('^' + regexLiteral(userCity.trim()) + '$', 'i');
      const pipeline = [
        { $match: filter },
        {
          $addFields: {
            _citySort: {
              $cond: [
                { $regexMatch: { input: { $ifNull: ['$city', ''] }, regex: cityPattern } },
                0,
                1,
              ],
            },
          },
        },
        { $sort: { _citySort: 1, name: 1, _id: 1 } },
        { $skip: skip },
        { $limit: limit },
        {
          $project: {
            name: 1,
            format: 1,
            city: 1,
            startDate: 1,
            endDate: 1,
            registrationOpen: 1,
            teams: 1,
            createdBy: 1,
          },
        },
      ];
      const raw = await Tournament.aggregate(pipeline);
      list = await Tournament.populate(raw, { path: 'teams', select: teamIdentity });
    } else {
      list = await Tournament.find(filter)
        .select('name format city startDate endDate registrationOpen teams createdBy')
        .sort({ name: 1, _id: 1 })
        .skip(skip)
        .limit(limit)
        .populate('teams', teamIdentity)
        .lean();
    }

    const ids = list.map((item) => item._id);
    const games = ids.length
      ? await Match.find({ tournamentId: { $in: ids }, visibility: 'public' })
          .select('tournamentId status')
          .lean()
      : [];
    const byTournament = new Map();
    for (const game of games) {
      const key = String(game.tournamentId);
      if (!byTournament.has(key)) byTournament.set(key, []);
      byTournament.get(key).push(game.status);
    }

    const enriched = list.map((item) => {
      const statuses = byTournament.get(String(item._id)) || [];
      const hasLive = statuses.some((s) => ['live', 'innings-break'].includes(s));
      const status = hasLive
        ? 'Live'
        : item.registrationOpen !== false && statuses.length === 0
          ? 'Registration open'
          : 'Upcoming';
      const resolvedCity = item.city || item.teams?.[0]?.city || '';
      return {
        ...item,
        city: resolvedCity,
        status,
        matchesCount: statuses.length,
      };
    });

    success(res, enriched);
  });

  router.post('/', requireAuth, async (req, res) => {
    const details = input.parse(req.body);
    await validTeams(details.teams);
    success(res, await Tournament.create({ ...details, createdBy: req.userId }), 201);
  });

  router.post('/:id/register', requireAuth, async (req, res) => {
    const tournamentId = id.parse(req.params.id);
    const { teamId } = z.object({ teamId: id }).parse(req.body);
    const tournament = await Tournament.findById(tournamentId);
    if (!tournament) notFound('We couldn’t find that tournament.');
    if (tournament.registrationOpen === false) {
      throw new HttpError(409, 'Registration is closed for this tournament.');
    }
    const team = await Team.findById(teamId);
    if (!team) notFound('We couldn’t find that team.');
    if (!owned(team.createdBy, req.userId)) {
      forbidden('Only the team manager can register this team.');
    }
    if (tournament.teams.some((t) => owned(t, team._id))) {
      throw new HttpError(409, 'This team is already registered in the tournament.');
    }
    if (tournament.teams.length >= 32) {
      throw new HttpError(409, 'This tournament is already full.');
    }
    tournament.teams.push(team._id);
    await tournament.save();
    await req.app.locals.notify?.(tournament.createdBy, req.userId, 'tournament_fixtures', {
      tournamentId: tournament._id,
      message: `${team.name} registered for ${tournament.name}`,
      link: '/tournament/' + tournament._id,
    });
    success(res, await findTournament(tournament._id));
  });

  router.get('/:id', async (req, res) => {
    const { matches: _matches, ...tournament } = await findTournament(req.params.id);
    success(res, tournament);
  });
  router.patch('/:id', requireAuth, async (req, res) => {
    const tournamentId = id.parse(req.params.id);
    const details = input.partial().parse(req.body);
    const updated = await transact(async (session) => {
      const tournament = await findTournament(tournamentId, session);
      checkOwner(tournament, req.userId);
      if (details.teams) {
        await validTeams(details.teams, session);
        const games = await Match.exists({
          tournamentId,
          $or: [{ teamA: { $nin: details.teams } }, { teamB: { $nin: details.teams } }],
        }).session(session);
        if (games) throw new HttpError(409, 'Detach matches before removing their teams.');
      }
      return Tournament.findByIdAndUpdate(tournamentId, { $set: details }, { new: true, session });
    });
    success(res, updated);
  });
  router.delete('/:id', requireAuth, async (req, res) => {
    const tournamentId = id.parse(req.params.id);
    await transact(async (session) => {
      checkOwner(await findTournament(tournamentId, session), req.userId);
      await Match.updateMany(
        { tournamentId },
        { $unset: { tournamentId: 1 }, $inc: { revision: 1 } },
        { session },
      );
      await MatchPlayerStats.updateMany(
        { tournamentId },
        { $unset: { tournamentId: 1 } },
        { session },
      );
      await Tournament.deleteOne({ _id: tournamentId }, { session });
    });
    success(res);
  });
  router.get('/:id/table', async (req, res) => {
    const tournament = await findTournament(req.params.id);
    const games = await Match.find({
      tournamentId: tournament._id,
      visibility: 'public',
      status: { $in: ['completed', 'abandoned'] },
    })
      .select(
        'teamA teamB result innings playersPerSide oversPerInnings ballsPerOver singleBatting',
      )
      .lean();
    success(res, pointsTable(tournament.teams, games));
  });
  router.get('/:id/leaderboard', async (req, res) => {
    const tournament = await findTournament(req.params.id);
    success(
      res,
      await leaderboard({
        ...leaderInput.parse({ ...req.query, tournamentId: String(tournament._id) }),
        userId: req.userId,
      }),
    );
  });
  router.post('/:id/matches', requireAuth, (req, res) => modifyMatch(req, res, true));
  router.delete('/:id/matches/:matchId', requireAuth, (req, res) => modifyMatch(req, res, false));
  return router;
}

async function modifyMatch(req, res, attaching) {
  const tournamentId = id.parse(req.params.id);
  const matchId = id.parse(attaching ? req.body?.matchId : req.params.matchId);
  await transact(async (session) => {
    const tournament = await findTournament(tournamentId, session);
    checkOwner(tournament, req.userId);
    const match = await Match.findById(matchId).session(session).lean();
    if (!match || !owned(match.createdBy, req.userId)) notFound('Choose a match you created.');
    if (attaching) {
      if (match.tournamentId && !owned(match.tournamentId, tournamentId))
        throw new HttpError(409, 'This match already belongs to another tournament.');
      await attachTournament(tournamentId, match, session);
      await recordTournamentMatch(tournamentId, matchId, session);
    } else {
      if (!owned(match.tournamentId, tournamentId))
        notFound('That match isn’t in this tournament.');
      await Tournament.updateOne(
        { _id: tournamentId },
        { $pull: { matches: matchId } },
        { session },
      );
    }
    const change = attaching ? { $set: { tournamentId } } : { $unset: { tournamentId: 1 } };
    await Match.updateOne({ _id: matchId }, { ...change, $inc: { revision: 1 } }, { session });
    await MatchPlayerStats.updateMany({ matchId }, change, { session });
  });
  if (attaching) {
    const t = await Tournament.findById(tournamentId).populate('teams', 'createdBy').lean();
    const managers = [
      ...new Set((t?.teams || []).map((tm) => String(tm.createdBy)).filter(Boolean)),
    ];
    await Promise.all(
      managers.map((uid) =>
        req.app.locals.notify?.(uid, req.userId, 'tournament_fixtures', {
          tournamentId,
          matchId,
          message: `New fixture published in ${t?.name || 'a tournament'}`,
          link: '/tournament/' + tournamentId,
        }),
      ),
    ).catch(() => {});
  }
  success(res);
}
