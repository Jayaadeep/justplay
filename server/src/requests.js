import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireAuth } from './auth.js';
import {
  forbidden,
  HttpError,
  id,
  notFound,
  owned,
  safeTokenEqual,
  success,
  transact,
} from './http.js';
import { canScore, readMatch, withTeams } from './matches.js';
import { GuestDismissal, Match, MatchRequest, MatchWatch, Team } from './matchModels.js';
import { User } from './models.js';
import { loadGame } from './scoring.js';
import { MatchPlayerStats, refreshMatchStats } from './stats.js';
import { publicFields } from './users.js';

const codeParam = z
  .string()
  .trim()
  .transform((v) => v.replace(/\s+/g, '').toUpperCase())
  .refine((v) => v.length >= 4 && v.length <= 24, 'Enter a valid match code.');

function fuzzyMatchName(guestName = '', accountName = '') {
  const g = guestName.trim().toLowerCase();
  const a = accountName.trim().toLowerCase();
  if (!g || !a) return false;
  if (g === a) return true;
  const gFirst = g.split(/\s+/)[0];
  const aFirst = a.split(/\s+/)[0];
  if (aFirst.length >= 2 && (g.startsWith(aFirst) || a.startsWith(gFirst))) return true;
  return g.includes(aFirst) || a.includes(g);
}

async function resolveByCode(rawCode, { userId, token } = {}) {
  const clean = codeParam.parse(rawCode);
  const query = id.safeParse(rawCode.trim()).success
    ? { _id: rawCode.trim() }
    : { $or: [{ code: clean }, { scorerCode: clean }] };
  const match = await withTeams(
    Match.findOne(query).select('+shareToken +scorerCode').populate('createdBy', 'name username'),
  ).lean();
  if (!match) notFound(`No match with code ${clean}. Check the code with the scorer.`);
  if (
    match.visibility === 'private' &&
    !canScore(match, userId) &&
    !safeTokenEqual(token, match.shareToken)
  ) {
    notFound(`No match with code ${clean}. Check the code with the scorer.`);
  }
  const isScorerCode = match.scorerCode === clean;
  return { match, isScorerCode, clean };
}

export function joinRouter({ limiters } = {}) {
  const router = Router();
  const noop = (_req, _res, next) => next();
  const l = limiters || {};
  router.get('/:code', l.joinCode || noop, async (req, res) => {
    const token = z.string().max(64).optional().parse(req.query.token);
    const { match, isScorerCode } = await resolveByCode(req.params.code, {
      userId: req.userId,
      token,
    });
    const uid = req.userId;
    const inLineup = Boolean(
      uid &&
      [...(match.lineup?.teamA || []), ...(match.lineup?.teamB || [])].some((p) =>
        owned(p.userId, uid),
      ),
    );
    const alreadyScorer = Boolean(uid && canScore(match, uid));
    const alreadyJoined = alreadyScorer || inLineup;
    const pendingRequest = uid
      ? await MatchRequest.findOne({ matchId: match._id, userId: uid, status: 'pending' }).lean()
      : null;

    let guestMatches = [];
    if (uid) {
      const account = await User.findById(uid).select('name').lean();
      if (account) {
        for (const [side, teamObj] of [
          ['teamA', match.teamA],
          ['teamB', match.teamB],
        ]) {
          for (const p of match.lineup?.[side] || []) {
            if (!p.userId && fuzzyMatchName(p.name, account.name)) {
              guestMatches.push({
                playerId: p.playerId,
                name: p.name,
                teamId: teamObj._id,
                teamName: teamObj.name,
                teamShortName: teamObj.shortName,
              });
            }
          }
        }
      }
    }

    success(res, {
      match: {
        _id: match._id,
        title: match.title,
        code: match.code,
        status: match.status,
        type: match.type || 'local',
        teamA: match.teamA,
        teamB: match.teamB,
        oversPerInnings: match.oversPerInnings,
        venue: match.venue,
        city: match.city,
        scheduledAt: match.scheduledAt,
        scorerName: match.createdBy?.name || 'Scorer',
      },
      isScorerCode,
      alreadyJoined,
      alreadyScorer,
      pendingRequest,
      guestMatches,
    });
  });

  router.post('/:code', l.joinCode || noop, async (req, res) => {
    const { role, teamId, claimGuestId, token } = z
      .object({
        role: z.enum(['viewer', 'player', 'coscorer']),
        teamId: id.optional(),
        claimGuestId: z.string().max(64).optional(),
        token: z.string().max(64).optional(),
      })
      .parse(req.body);
    const shareToken = token || z.string().max(64).optional().parse(req.query.token);
    const { match, isScorerCode } = await resolveByCode(req.params.code, {
      userId: req.userId,
      token: shareToken,
    });

    if (role === 'viewer') {
      await readMatch(String(match._id), { userId: req.userId, token: shareToken });
      if (req.userId) {
        const resWatch = await MatchWatch.updateOne(
          { matchId: match._id, userId: req.userId },
          { $setOnInsert: { matchId: match._id, userId: req.userId } },
          { upsert: true },
        );
        if (resWatch.upsertedCount) {
          await Match.updateOne({ _id: match._id }, { $inc: { followersCount: 1 } });
        }
      }
      return success(res, { joined: true, role: 'viewer', matchId: match._id });
    }

    if (!req.userId) throw new HttpError(401, 'Sign in to join this match.', 'SIGN_IN');
    if (role === 'coscorer' && !isScorerCode) {
      throw new HttpError(403, 'A co-scorer invite code is required for scoring access.');
    }

    const reqType = role === 'coscorer' ? 'coscorer' : claimGuestId ? 'claim' : 'player';
    if (
      ['player', 'claim'].includes(reqType) &&
      ['completed', 'abandoned'].includes(match.status)
    ) {
      throw new HttpError(
        409,
        'You can only request to join an upcoming or live match.',
        'CONFLICT',
      );
    }

    const teamAId = match.teamA?._id || match.teamA;
    const teamBId = match.teamB?._id || match.teamB;
    if (reqType === 'player') {
      if (!teamId || ![teamAId, teamBId].some((t) => owned(t, teamId))) {
        throw new HttpError(422, 'Choose one of the two teams playing in this match.');
      }
    }

    let guestName = '';
    if (claimGuestId) {
      const slot = [...(match.lineup?.teamA || []), ...(match.lineup?.teamB || [])].find(
        (p) => p.playerId === claimGuestId && !p.userId,
      );
      if (!slot) throw new HttpError(404, 'That guest slot is no longer available.');
      guestName = slot.name;
    }

    const existing = await MatchRequest.findOne({
      matchId: match._id,
      userId: req.userId,
      type: reqType,
      status: 'pending',
    });
    if (existing) return success(res, { request: existing, status: 'pending' });

    const created = await MatchRequest.create({
      matchId: match._id,
      userId: req.userId,
      type: reqType,
      teamId: teamId || undefined,
      targetPlayerId: claimGuestId || undefined,
      guestName,
      status: 'pending',
    });

    const requester = await User.findById(req.userId).select('name').lean();
    const matchName = match.title || `${match.teamA.shortName} vs ${match.teamB.shortName}`;
    await Promise.all(
      (match.scorers || []).map((scorerId) =>
        req.app.locals.notify?.(
          scorerId,
          req.userId,
          reqType === 'claim' ? 'claim_request' : 'join_request',
          {
            matchId: match._id,
            message:
              reqType === 'coscorer'
                ? `${requester?.name || 'Someone'} requested co-scorer access in ${matchName}`
                : reqType === 'claim'
                  ? `${requester?.name || 'Someone'} wants to claim ${guestName}'s stats in ${matchName}`
                  : `${requester?.name || 'Someone'} wants to join ${matchName} as a player`,
            link: '/',
          },
        ),
      ),
    );
    success(res, { request: created, status: 'pending' }, 201);
  });

  return router;
}

export function requestsRouter({ limiters } = {}) {
  const router = Router();
  const noop = (_req, _res, next) => next();
  const l = limiters || {};
  router.get('/', requireAuth, async (req, res) => {
    const scoredMatches = await Match.find({ scorers: req.userId }).distinct('_id');
    if (!scoredMatches.length) return success(res, []);
    const list = await MatchRequest.find({ matchId: { $in: scoredMatches }, status: 'pending' })
      .sort({ createdAt: -1 })
      .populate('userId', publicFields)
      .populate({
        path: 'matchId',
        select: 'title code status teamA teamB',
        populate: [{ path: 'teamA teamB', select: 'name shortName' }],
      })
      .populate('teamId', 'name shortName')
      .lean();
    success(res, list);
  });

  router.post('/:id/approve', l.requests || noop, requireAuth, async (req, res) => {
    const reqId = id.parse(req.params.id);
    const updated = await transact(async (session) => {
      const request = await MatchRequest.findById(reqId).session(session);
      if (!request) notFound('We couldn’t find that request.');
      const match = await Match.findById(request.matchId).session(session);
      if (!match) notFound('That match no longer exists.');
      if (!canScore(match, req.userId)) forbidden('Only a match scorer can approve requests.');
      if (request.status !== 'pending') {
        throw new HttpError(409, 'This request has already been resolved.', 'CONFLICT');
      }

      const requester = await User.findById(request.userId)
        .select('name avatarUrl playerRole')
        .session(session)
        .lean();

      if (request.type === 'coscorer') {
        await Match.updateOne(
          { _id: match._id },
          { $addToSet: { scorers: request.userId } },
          { session },
        );
      } else if (request.type === 'claim' && request.targetPlayerId) {
        for (const side of ['teamA', 'teamB']) {
          const entry = match.lineup?.[side]?.find((p) => p.playerId === request.targetPlayerId);
          if (entry) {
            entry.userId = request.userId;
            if (requester?.name) entry.name = requester.name;
            if (requester?.avatarUrl) entry.avatarUrl = requester.avatarUrl;
          }
        }
        await match.save({ session });
        if (match.status === 'completed' && match.countsForStats !== false) {
          const game = await loadGame(match.toObject(), session);
          await refreshMatchStats(match.toObject(), game, session);
        }
      } else if (request.type === 'player' && request.teamId) {
        if (['completed', 'abandoned'].includes(match.status)) {
          throw new HttpError(
            409,
            'Cannot approve player joins after the match ended.',
            'CONFLICT',
          );
        }
        const side = owned(match.teamA, request.teamId)
          ? 'teamA'
          : owned(match.teamB, request.teamId)
            ? 'teamB'
            : null;
        if (!side) {
          throw new HttpError(422, 'Team does not belong to this match.');
        }
        const team = await Team.findById(request.teamId).session(session);
        if (!team) notFound('We couldn’t find that team.');

        let lineupPlayerId = String(new mongoose.Types.ObjectId());
        let playerRole = requester?.playerRole || 'all-rounder';
        const existingSlot = team.players.find((p) => owned(p.userId, request.userId));
        if (existingSlot) {
          lineupPlayerId = String(existingSlot._id);
          playerRole = existingSlot.role || playerRole;
        } else if (owned(team.createdBy, req.userId)) {
          if (team.players.length >= 60) {
            throw new HttpError(409, 'The team roster is full (60 players max).', 'ROSTER_FULL');
          }
          team.players.push({ userId: request.userId, role: playerRole });
          await team.save({ session });
          lineupPlayerId = String(team.players.at(-1)._id);
        }

        if (match.status === 'upcoming' && match.lineup?.[side]) {
          const exists = match.lineup[side].some((p) => owned(p.userId, request.userId));
          if (!exists) {
            match.lineup[side].push({
              playerId: lineupPlayerId,
              userId: request.userId,
              name: requester?.name || 'Player',
              avatarUrl: requester?.avatarUrl || '',
              role: playerRole,
            });
            match.playersPerSide = Math.max(match.playersPerSide, match.lineup[side].length);
            await match.save({ session });
          }
        }
      }

      request.status = 'approved';
      request.resolvedBy = req.userId;
      request.resolvedAt = new Date();
      await request.save({ session });
      return request;
    });

    await req.app.locals.notify?.(updated.userId, req.userId, 'request_approved', {
      matchId: updated.matchId,
      message: 'Your match request was approved',
      link: '/match/' + updated.matchId,
    });
    success(res, updated);
  });

  router.post('/:id/reject', l.requests || noop, requireAuth, async (req, res) => {
    const reqId = id.parse(req.params.id);
    const rejected = await transact(async (session) => {
      const request = await MatchRequest.findById(reqId).session(session);
      if (!request) notFound('We couldn’t find that request.');
      const match = await Match.findById(request.matchId).session(session).lean();
      if (!match) notFound('That match no longer exists.');
      if (!canScore(match, req.userId)) forbidden('Only a match scorer can reject requests.');
      if (request.status !== 'pending') {
        throw new HttpError(409, 'This request has already been resolved.', 'CONFLICT');
      }
      request.status = 'rejected';
      request.resolvedBy = req.userId;
      request.resolvedAt = new Date();
      await request.save({ session });
      return request;
    });
    await req.app.locals.notify?.(rejected.userId, req.userId, 'request_rejected', {
      matchId: rejected.matchId,
      message: 'Your match request was declined',
      link: '/match/' + rejected.matchId,
    });
    success(res, rejected);
  });
  return router;
}

export function claimsRouter({ limiters } = {}) {
  const router = Router();
  const noop = (_req, _res, next) => next();
  const l = limiters || {};
  router.get('/suggestions', requireAuth, async (req, res) => {
    const account = await User.findById(req.userId).select('name city').lean();
    if (!account) return success(res, []);
    const [dismissed, pending, statsRows] = await Promise.all([
      GuestDismissal.find({ userId: req.userId }).lean(),
      MatchRequest.find({ userId: req.userId, type: 'claim', status: 'pending' }).lean(),
      MatchPlayerStats.find({ isGuest: true, isPublic: true })
        .sort({ date: -1 })
        .limit(80)
        .populate({
          path: 'matchId',
          select: 'title code venue scheduledAt teamA teamB status visibility',
          populate: [{ path: 'teamA teamB', select: 'name shortName' }],
        })
        .lean(),
    ]);
    const dismissedSet = new Set(dismissed.map((d) => `${d.matchId}:${d.playerId}`));
    const pendingSet = new Set(pending.map((p) => `${p.matchId}:${p.targetPlayerId}`));
    const suggestions = [];
    for (const row of statsRows) {
      if (!row.matchId || row.matchId.visibility === 'private') continue;
      const key = `${row.matchId._id}:${row.playerId}`;
      if (dismissedSet.has(key) || pendingSet.has(key)) continue;
      if (fuzzyMatchName(row.playerName, account.name)) {
        suggestions.push({
          matchId: row.matchId._id,
          playerId: row.playerId,
          guestName: row.playerName,
          teamShortName: row.teamShortName,
          runs: row.runs || 0,
          wickets: row.wickets || 0,
          match: row.matchId,
        });
      }
      if (suggestions.length >= 6) break;
    }
    success(res, suggestions);
  });

  router.post('/', l.requests || noop, requireAuth, async (req, res) => {
    const { matchId, playerId } = z
      .object({ matchId: id, playerId: z.string().min(1).max(64) })
      .parse(req.body);
    await readMatch(matchId, { userId: req.userId });
    const match = await Match.findById(matchId).populate('teamA teamB', 'shortName').lean();
    if (!match || match.visibility === 'private') {
      notFound('We couldn’t find that match.');
    }
    if (match.status === 'abandoned') {
      throw new HttpError(409, 'Stats cannot be claimed for abandoned matches.', 'CONFLICT');
    }
    const slot = [...(match.lineup?.teamA || []), ...(match.lineup?.teamB || [])].find(
      (p) => p.playerId === playerId && !p.userId,
    );
    if (!slot) notFound('That guest player slot is no longer available.');
    const existing = await MatchRequest.findOne({
      matchId,
      userId: req.userId,
      targetPlayerId: playerId,
      type: 'claim',
      status: 'pending',
    });
    if (existing) return success(res, existing);
    const created = await MatchRequest.create({
      matchId,
      userId: req.userId,
      type: 'claim',
      targetPlayerId: playerId,
      guestName: slot.name,
      status: 'pending',
    });
    const requester = await User.findById(req.userId).select('name').lean();
    const matchName = match.title || `${match.teamA?.shortName} vs ${match.teamB?.shortName}`;
    await Promise.all(
      (match.scorers || []).map((scorerId) =>
        req.app.locals.notify?.(scorerId, req.userId, 'claim_request', {
          matchId,
          message: `${requester?.name || 'Someone'} wants to claim ${slot.name}'s stats in ${matchName}`,
          link: '/',
        }),
      ),
    );
    success(res, created, 201);
  });

  router.post('/dismiss', requireAuth, async (req, res) => {
    const { matchId, playerId } = z
      .object({ matchId: id, playerId: z.string().min(1).max(64) })
      .parse(req.body);
    await GuestDismissal.updateOne(
      { userId: req.userId, matchId, playerId },
      { $setOnInsert: { userId: req.userId, matchId, playerId } },
      { upsert: true },
    );
    success(res, { dismissed: true });
  });
  return router;
}
