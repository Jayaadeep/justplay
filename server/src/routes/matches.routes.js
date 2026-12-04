import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config/env.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { Match, MatchWatch } from '../models/match.model.js';
import { Team } from '../models/team.model.js';
import { User } from '../models/user.model.js';
import { uniqueCode } from '../services/matchCode.service.js';
import { forbidden, HttpError, notFound, success } from '../utils/httpError.js';
import {
  id,
  indexedSearchIds,
  owned,
  paging,
  regexLiteral,
  safeTokenEqual,
  text,
  transact,
} from '../utils/validators.js';
import { teamIdentity } from './teams.routes.js';
import { publicFields } from './users.routes.js';

const tossInput = z.object({ wonBy: id, decision: z.enum(['bat', 'bowl']) });
const lineupInput = z.object({
  teamA: z.array(id).min(2).max(11),
  teamB: z.array(id).min(2).max(11),
  opener: id,
  nonStriker: id.nullable().optional(),
  bowler: id,
  keeper: id.nullable().optional(),
});
const detailsInput = z.object({
  title: text(90).optional(),
  scheduledAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
  venue: text(140, 2),
  city: text(80).optional(),
  coordinates: z
    .object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) })
    .optional(),
  umpires: text(120).optional(),
  oversPerInnings: z.number().int().min(1).max(50),
  ballsPerOver: z.number().int().min(4).max(8).default(6),
  playersPerSide: z.number().int().min(2).max(11).default(11),
  maxOversPerBowler: z.number().int().min(1).max(50).optional(),
  singleBatting: z.boolean().default(false),
  countsForStats: z.boolean().default(true),
  type: z.enum(['local', 'international']).default('local'),
  ballType: z.enum(['tennis', 'leather', 'other']),
  visibility: z.enum(['public', 'private']),
});
const createInput = detailsInput.extend({
  teamA: id,
  teamB: id,
  toss: tossInput.optional(),
  lineup: lineupInput.optional(),
  tournamentId: id.optional(),
});

export const shortMatch =
  'title code type countsForStats ballsPerOver followersCount teamA teamB scheduledAt venue city oversPerInnings playersPerSide singleBatting status innings result visibility tournamentId updatedAt';
export const canScore = (match, userId) =>
  Boolean(userId && match.scorers?.some((scorer) => owned(scorer._id || scorer, userId)));
export const homeBatting = (match) =>
  Boolean(match.toss?.wonBy) &&
  owned(match.toss.wonBy, match.teamA._id || match.teamA) === (match.toss.decision === 'bat');

export async function readMatch(matchId, { userId, token, session } = {}) {
  const match = await Match.findById(id.parse(matchId))
    .select('+shareToken')
    .session(session || null)
    .lean();
  if (
    !match ||
    (match.visibility === 'private' &&
      !canScore(match, userId) &&
      !safeTokenEqual(token, match.shareToken))
  ) {
    notFound('We couldn’t find that match. A private match needs its full link.');
  }
  return match;
}

export const withTeams = (query) => query.populate('teamA teamB', teamIdentity);

async function readTeams(teamA, teamB, session) {
  if (owned(teamA, teamB)) throw new HttpError(422, 'Choose two different teams.');
  const teams = await Team.find({ _id: { $in: [teamA, teamB] } })
    .populate('players.userId', publicFields)
    .session(session || null)
    .lean();
  const first = teams.find((team) => owned(team._id, teamA));
  const second = teams.find((team) => owned(team._id, teamB));
  if (!first || !second) notFound('Choose two available teams.');
  return [first, second];
}

function validateToss(input, teamA, teamB) {
  if (![teamA, teamB].some((team) => owned(team, input.wonBy)))
    throw new HttpError(422, 'The toss winner must be one of the teams.');
  return input;
}

function validateLineup(input, match, [teamA, teamB]) {
  if (!match.toss?.wonBy) throw new HttpError(409, 'Record the toss before choosing the lineup.');
  const snapshots = [teamA, teamB].map((team, index) => {
    const ids = input[index ? 'teamB' : 'teamA'];
    if (ids.length !== match.playersPerSide || new Set(ids).size !== ids.length) {
      throw new HttpError(
        422,
        'Choose exactly ' + match.playersPerSide + ' different players on each team.',
      );
    }
    return ids.map((playerId) => {
      const player = team.players.find((entry) => owned(entry._id, playerId));
      if (!player || (!player.userId && !player.guestName))
        throw new HttpError(422, 'Every selected player must be on the team roster.');
      return {
        playerId,
        userId: player.userId?._id,
        name: player.userId?.name || player.guestName,
        role: player.role || player.userId?.playerRole,
        avatarUrl: player.userId?.avatarUrl,
      };
    });
  });
  const registered = snapshots
    .flat()
    .map((player) => String(player.userId || ''))
    .filter(Boolean);
  if (registered.length !== new Set(registered).size)
    throw new HttpError(422, 'A player can only be in one lineup for this match.');
  const batting = input[homeBatting(match) ? 'teamA' : 'teamB'];
  const fielding = input[homeBatting(match) ? 'teamB' : 'teamA'];
  if (match.singleBatting) {
    if (!batting.includes(input.opener) || !fielding.includes(input.bowler)) {
      throw new HttpError(422, 'Choose an opening batter and an opening bowler.');
    }
    return { ...input, nonStriker: null, keeper: null, teamA: snapshots[0], teamB: snapshots[1] };
  }
  if (
    !input.nonStriker ||
    !input.keeper ||
    input.opener === input.nonStriker ||
    input.bowler === input.keeper ||
    ![input.opener, input.nonStriker].every((player) => batting.includes(player)) ||
    ![input.bowler, input.keeper].every((player) => fielding.includes(player))
  ) {
    throw new HttpError(
      422,
      'Choose two different openers, a bowler, and a different wicketkeeper.',
    );
  }
  return { ...input, teamA: snapshots[0], teamB: snapshots[1] };
}

function requireScorer(match, req) {
  if (!canScore(match, req.userId)) forbidden('Only the assigned scorers can change this match.');
}
function unlocked(match) {
  if (match.status !== 'upcoming')
    throw new HttpError(409, 'The lineup is locked once scoring begins.');
}

async function decorateMatches(matches, userId) {
  const tournamentIds = [
    ...new Set(
      matches
        .map((m) => m.tournamentId)
        .filter(Boolean)
        .map(String),
    ),
  ];
  const [watched, tournaments] = await Promise.all([
    userId
      ? MatchWatch.find({
          userId,
          matchId: { $in: matches.map((match) => match._id) },
        }).distinct('matchId')
      : Promise.resolve([]),
    tournamentIds.length
      ? Match.model('Tournament')
          .find({ _id: { $in: tournamentIds } })
          .select('name')
          .lean()
      : Promise.resolve([]),
  ]);
  const tournamentNames = new Map(tournaments.map((t) => [String(t._id), t.name]));
  const watching = new Set(watched.map(String));
  return matches.map(({ scorers, shareToken, ...match }) => ({
    ...match,
    competitionName: match.tournamentId
      ? tournamentNames.get(String(match.tournamentId)) || ''
      : '',
    watching: watching.has(String(match._id)),
    canScore: canScore({ scorers }, userId),
    ...(match.visibility === 'private' ? { shareToken } : {}),
  }));
}

export async function orderedLiveMatches(userId, city = '', limit = 12) {
  const uidObj = userId ? new mongoose.Types.ObjectId(userId) : null;
  const visibility = uidObj
    ? { $or: [{ visibility: 'public' }, { scorers: uidObj }] }
    : { visibility: 'public' };
  const watchedIds = uidObj ? await MatchWatch.find({ userId: uidObj }).distinct('matchId') : [];
  const normCity = (city || '').trim();
  const cityPattern = normCity ? new RegExp('^' + regexLiteral(normCity) + '$', 'i') : null;

  const pipeline = [
    { $match: { ...visibility, status: { $in: ['live', 'innings-break'] } } },
    {
      $addFields: {
        priority: uidObj
          ? {
              $cond: [
                { $in: [uidObj, { $ifNull: ['$scorers', []] }] },
                0,
                {
                  $cond: [
                    {
                      $or: [
                        { $in: [uidObj, { $ifNull: ['$lineup.teamA.userId', []] }] },
                        { $in: [uidObj, { $ifNull: ['$lineup.teamB.userId', []] }] },
                      ],
                    },
                    1,
                    {
                      $cond: [
                        { $in: ['$_id', watchedIds] },
                        2,
                        cityPattern
                          ? {
                              $cond: [
                                {
                                  $regexMatch: {
                                    input: { $ifNull: ['$city', ''] },
                                    regex: cityPattern,
                                  },
                                },
                                3,
                                4,
                              ],
                            }
                          : 4,
                      ],
                    },
                  ],
                },
              ],
            }
          : cityPattern
            ? {
                $cond: [
                  { $regexMatch: { input: { $ifNull: ['$city', ''] }, regex: cityPattern } },
                  3,
                  4,
                ],
              }
            : 4,
      },
    },
    { $sort: { priority: 1, followersCount: -1, updatedAt: -1 } },
    { $limit: limit },
  ];

  const rows = await Match.aggregate(pipeline);
  const populated = await Match.populate(rows, { path: 'teamA teamB', select: teamIdentity });
  const decorated = await decorateMatches(populated, userId);
  return decorated.map((m, i) => {
    const { lineup: _lineup, priority: _prio, ...clean } = m;
    return {
      clean,
      priority: rows[i].priority,
      inLineup: rows[i].priority === 1,
    };
  });
}

export async function followMatch(req, res, adding) {
  const match = await readMatch(req.params.id, {
    userId: req.userId,
    token: z.string().max(64).optional().parse(req.query.token),
  });
  const search = { matchId: match._id, userId: req.userId };
  if (adding) {
    const result = await MatchWatch.updateOne(search, { $setOnInsert: search }, { upsert: true });
    if (result.upsertedCount) {
      await Match.updateOne({ _id: match._id }, { $inc: { followersCount: 1 } });
    }
  } else {
    const result = await MatchWatch.deleteOne(search);
    if (result.deletedCount) {
      await Match.updateOne(
        { _id: match._id, followersCount: { $gt: 0 } },
        { $inc: { followersCount: -1 } },
      );
    }
  }
  const latest = await Match.findById(match._id).select('followersCount').lean();
  success(res, { watching: adding, followersCount: latest?.followersCount ?? 0 });
}

export async function matchCounts(visibility, city = '') {
  const cleanCity = city.trim();
  const [live, upcoming, completed, nearMeLive] = await Promise.all([
    Match.countDocuments({ ...visibility, status: { $in: ['live', 'innings-break'] } }),
    Match.countDocuments({ ...visibility, status: 'upcoming' }),
    Match.countDocuments({ ...visibility, status: { $in: ['completed', 'abandoned'] } }),
    cleanCity
      ? Match.countDocuments({
          ...visibility,
          status: { $in: ['live', 'innings-break'] },
          city: new RegExp('^' + regexLiteral(cleanCity) + '$', 'i'),
        })
      : Promise.resolve(0),
  ]);
  return { live, upcoming, completed, nearMeLive };
}

export function matchesRouter({ limiters } = {}) {
  const router = Router();
  const noop = (_req, _res, next) => next();
  const l = limiters || {};
  router.get('/counts', async (req, res) => {
    const { city } = z.object({ city: text(80).optional() }).parse(req.query);
    const visibility = req.userId
      ? { $or: [{ visibility: 'public' }, { scorers: req.userId }] }
      : { visibility: 'public' };
    success(res, await matchCounts(visibility, city || ''));
  });

  router.get('/live', async (req, res) => {
    const { city, limit } = z
      .object({
        city: text(80).optional(),
        limit: z.coerce.number().int().min(1).max(30).default(12),
      })
      .parse(req.query);
    const list = await orderedLiveMatches(req.userId, city, limit);
    success(
      res,
      list.map((entry) => entry.clean),
    );
  });

  router.get(
    '/',
    (req, res, next) => (req.query.q ? (l.search || noop)(req, res, next) : next()),
    async (req, res) => {
      const {
        status,
        filter: filterMode,
        city,
        q,
        team,
        player,
        mine,
        tournament,
        tournamentId,
        skip,
        limit,
      } = z
        .object({
          status: z.enum(['live', 'upcoming', 'scheduled', 'completed', 'abandoned']).optional(),
          filter: z.enum(['all', 'near', 'mine', 'intl']).optional(),
          city: text(80).optional(),
          q: text(100).optional(),
          team: id.optional(),
          player: id.optional(),
          mine: z.enum(['scoring', 'teams', 'all']).optional(),
          tournament: z.enum(['true']).optional(),
          tournamentId: id.optional(),
          ...paging,
        })
        .parse(req.query);
      if ((mine || filterMode === 'mine') && !req.userId) return success(res, []);
      const visibility = req.userId
        ? { $or: [{ visibility: 'public' }, { scorers: req.userId }] }
        : { visibility: 'public' };
      const filters = [visibility];
      const resolvedStatus = status === 'scheduled' ? 'upcoming' : status;
      if (resolvedStatus === 'live') filters.push({ status: { $in: ['live', 'innings-break'] } });
      else if (resolvedStatus === 'completed')
        filters.push({ status: { $in: ['completed', 'abandoned'] } });
      else if (resolvedStatus) filters.push({ status: resolvedStatus });
      if (filterMode === 'intl') filters.push({ type: 'international' });
      if (city || filterMode === 'near') {
        const targetCity =
          city || (req.userId ? (await User.findById(req.userId).select('city').lean())?.city : '');
        if (!targetCity) return success(res, []);
        filters.push({ city: new RegExp('^' + regexLiteral(targetCity) + '$', 'i') });
      }
      if (q) {
        const upper = q.trim().toUpperCase();
        const [teamIds, matchIds] = await Promise.all([
          indexedSearchIds(Team, ['name', 'shortName', 'city'], q),
          indexedSearchIds(Match, ['title', 'venue', 'city'], q, visibility),
        ]);
        filters.push({
          $or: [
            { _id: { $in: matchIds } },
            { code: upper },
            { teamA: { $in: teamIds } },
            { teamB: { $in: teamIds } },
          ],
        });
      }
      if (team) filters.push({ $or: [{ teamA: team }, { teamB: team }] });
      if (player)
        filters.push({
          $or: [{ 'lineup.teamA.userId': player }, { 'lineup.teamB.userId': player }],
        });
      if (tournament || tournamentId) filters.push({ tournamentId: tournamentId || { $ne: null } });
      if (mine === 'scoring') filters.push({ scorers: req.userId });
      if (mine === 'all' || filterMode === 'mine') {
        const watchedIds = await MatchWatch.find({ userId: req.userId }).distinct('matchId');
        filters.push({
          $or: [
            { scorers: req.userId },
            { 'lineup.teamA.userId': req.userId },
            { 'lineup.teamB.userId': req.userId },
            { _id: { $in: watchedIds } },
          ],
        });
      }
      if (mine === 'teams') {
        const own = await Team.find({
          $or: [{ createdBy: req.userId }, { 'players.userId': req.userId }],
        })
          .select('_id')
          .lean();
        const ids = { $in: own.map((entry) => entry._id) };
        filters.push({ $or: [{ teamA: ids }, { teamB: ids }] });
      }
      const matches = await withTeams(Match.find({ $and: filters }))
        .select(shortMatch + ' scorers +shareToken')
        .sort({ scheduledAt: resolvedStatus === 'upcoming' ? 1 : -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean();
      success(res, await decorateMatches(matches, req.userId));
    },
  );

  router.post('/', l.createMatch || noop, requireAuth, async (req, res) => {
    const { lineup, toss, tournamentId, ...input } = createInput.parse(req.body);
    const max = input.maxOversPerBowler ?? Math.ceil(input.oversPerInnings / 5);
    if (max > input.oversPerInnings)
      throw new HttpError(422, 'A bowler can’t be given more overs than the innings.');
    const { match, controlledTeamIds } = await transact(async (session) => {
      const teams = await readTeams(input.teamA, input.teamB, session);
      const memberOrOwner = teams.some(
        (team) =>
          owned(team.createdBy, req.userId) ||
          team.players.some((player) => owned(player.userId?._id || player.userId, req.userId)),
      );
      if (!memberOrOwner) {
        forbidden('You must own or belong to at least one of the two teams.');
      }
      const controlled = new Set(
        teams.filter((t) => owned(t.createdBy, req.userId)).map((t) => String(t._id)),
      );
      const code = await uniqueCode(Match, 'code', session);
      const scorerCode = await uniqueCode(Match, 'scorerCode', session);
      const setup = {
        ...input,
        code,
        scorerCode,
        city: input.city || teams[0].city,
        maxOversPerBowler: max,
        createdBy: req.userId,
        scorers: [req.userId],
        ...(input.visibility === 'private'
          ? { shareToken: randomBytes(18).toString('base64url') }
          : {}),
      };
      if (toss) setup.toss = validateToss(toss, input.teamA, input.teamB);
      if (lineup) setup.lineup = validateLineup(lineup, setup, teams);
      if (tournamentId) {
        if (!req.app.locals.attachTournament)
          throw new HttpError(422, 'Choose an available tournament.');
        setup.tournamentId = await req.app.locals.attachTournament(tournamentId, setup, session);
      }
      const [created] = await Match.create([setup], { session });
      if (tournamentId)
        await req.app.locals.recordTournamentMatch(tournamentId, created._id, session);
      return { match: created, controlledTeamIds: controlled };
    });

    if (match.status === 'upcoming' && new Date(match.scheduledAt).getTime() > Date.now() + 60000) {
      const inviteIds = [];
      if (controlledTeamIds.has(String(match.teamA))) {
        inviteIds.push(...(match.lineup?.teamA || []).map((p) => p.userId).filter(Boolean));
      }
      if (controlledTeamIds.has(String(match.teamB))) {
        inviteIds.push(...(match.lineup?.teamB || []).map((p) => p.userId).filter(Boolean));
      }
      const uniqueIds = [...new Set(inviteIds.map(String))];
      await Promise.all(
        uniqueIds.map((uid) =>
          req.app.locals.notify?.(uid, req.userId, 'match', {
            matchId: match._id,
            message: `You're invited to ${match.title || 'an upcoming match'}`,
            link: '/match/' + match._id,
          }),
        ),
      ).catch(() => {});
    }
    success(res, match, 201);
  });

  router.get('/:id', async (req, res) => {
    const { token } = z.object({ token: z.string().max(64).optional() }).parse(req.query);
    const match = await readMatch(req.params.id, { userId: req.userId, token });
    const scoring = canScore(match, req.userId);
    const populated = await Match.populate(match, [
      { path: 'teamA teamB', select: teamIdentity },
      { path: 'scorers', select: publicFields },
    ]);
    const [watch, state, momentsCount] = await Promise.all([
      req.userId ? MatchWatch.exists({ matchId: match._id, userId: req.userId }) : false,
      req.app.locals.matchState?.(match),
      req.app.locals.momentCount ? req.app.locals.momentCount(match._id) : 0,
    ]);
    const competitionName = match.tournamentId
      ? (await Match.model('Tournament').findById(match.tournamentId).select('name').lean())
          ?.name || ''
      : '';
    const regA = (match.lineup?.teamA || []).filter((p) => Boolean(p.userId)).length;
    const regB = (match.lineup?.teamB || []).filter((p) => Boolean(p.userId)).length;
    const minRegistered = Math.min(regA, regB);
    const eligibilityReasons = [];
    if (match.visibility !== 'public') eligibilityReasons.push('it is a private match');
    if (match.countsForStats === false) eligibilityReasons.push('it is marked as friendly only');
    if (Number(match.oversPerInnings || 0) < config.leaderboardMinOvers) {
      eligibilityReasons.push(`it has fewer than ${config.leaderboardMinOvers} overs per innings`);
    }
    if (
      config.leaderboardMinRegisteredPerSide > 0 &&
      minRegistered < config.leaderboardMinRegisteredPerSide
    ) {
      eligibilityReasons.push(
        `each side needs at least ${config.leaderboardMinRegisteredPerSide} registered players`,
      );
    }
    const hasGuests = [...(match.lineup?.teamA || []), ...(match.lineup?.teamB || [])].some(
      (p) => !p.userId,
    );
    const { shareToken, scorerCode, ...visible } = populated;
    success(res, {
      ...visible,
      shareToken,
      ...(scoring ? { scorerCode } : {}),
      canScore: scoring,
      watching: Boolean(watch),
      momentsCount: momentsCount || 0,
      competitionName,
      leaderboardEligibility: {
        counts: eligibilityReasons.length === 0,
        minOvers: config.leaderboardMinOvers,
        minRegisteredPerSide: config.leaderboardMinRegisteredPerSide,
        hasGuests,
        reasons: eligibilityReasons,
      },
      ...(state ? { state } : {}),
    });
  });

  router.post('/:id/scorer-code', requireAuth, async (req, res) => {
    const match = await readMatch(req.params.id, { userId: req.userId });
    requireScorer(match, req);
    let code = match.scorerCode;
    if (!code) {
      code = await uniqueCode(Match, 'scorerCode');
      await Match.updateOne({ _id: match._id }, { $set: { scorerCode: code } });
    }
    success(res, { scorerCode: code });
  });

  router.patch('/:id/toss', requireAuth, async (req, res) => {
    const match = await readMatch(req.params.id, { userId: req.userId });
    requireScorer(match, req);
    unlocked(match);
    const toss = validateToss(tossInput.parse(req.body), match.teamA, match.teamB);
    const changed = !owned(toss.wonBy, match.toss?.wonBy) || toss.decision !== match.toss?.decision;
    const data = await Match.findOneAndUpdate(
      { _id: match._id, status: 'upcoming', revision: match.revision },
      {
        $set: { toss },
        $inc: { revision: 1 },
        ...(changed ? { $unset: { lineup: 1 } } : {}),
      },
      { new: true },
    );
    if (!data) throw new HttpError(409, 'The match changed. Refresh and try again.');
    success(res, data);
  });
  router.patch('/:id/lineup', requireAuth, async (req, res) => {
    const match = await readMatch(req.params.id, { userId: req.userId });
    requireScorer(match, req);
    unlocked(match);
    const { singleBatting, ...body } = lineupInput
      .extend({ singleBatting: z.boolean().optional() })
      .parse(req.body);
    const mode = singleBatting ?? Boolean(match.singleBatting);
    const lineup = validateLineup(
      body,
      { ...match, singleBatting: mode },
      await readTeams(match.teamA, match.teamB),
    );
    const data = await Match.findOneAndUpdate(
      { _id: match._id, status: 'upcoming', revision: match.revision },
      { $set: { lineup, singleBatting: mode }, $inc: { revision: 1 } },
      { new: true },
    );
    if (!data) throw new HttpError(409, 'The match changed. Refresh and try again.');
    success(res, data);
  });
  router.patch('/:id/scorers', requireAuth, async (req, res) => {
    const match = await readMatch(req.params.id, { userId: req.userId });
    if (!owned(match.createdBy, req.userId))
      forbidden('Only the match creator can assign a scorer.');
    if (['completed', 'abandoned'].includes(match.status)) {
      throw new HttpError(409, 'Scorers cannot be changed after a match ends.', 'CONFLICT');
    }
    const { userId, action } = z
      .object({ userId: id, action: z.enum(['add', 'remove']).default('add') })
      .parse(req.body);
    if (action === 'remove') {
      if (owned(userId, match.createdBy)) {
        throw new HttpError(409, 'The match creator cannot be removed as a scorer.', 'CONFLICT');
      }
      const updated = await Match.findByIdAndUpdate(
        match._id,
        { $pull: { scorers: userId } },
        { new: true },
      )
        .select('scorers')
        .lean();
      return success(res, { scorers: updated?.scorers || [] });
    }
    if (!(await User.exists({ _id: userId, deletedAt: null })))
      notFound('We couldn’t find that player.');
    const updated = await Match.findByIdAndUpdate(
      match._id,
      { $addToSet: { scorers: userId } },
      { new: true },
    )
      .select('scorers')
      .lean();
    success(res, { scorers: updated?.scorers || [] });
  });
  router.post('/:id/watch', l.follow || noop, requireAuth, (req, res) =>
    followMatch(req, res, true),
  );
  router.delete('/:id/watch', l.follow || noop, requireAuth, (req, res) =>
    followMatch(req, res, false),
  );
  return router;
}
