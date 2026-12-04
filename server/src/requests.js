import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from './auth.js';
import { forbidden, HttpError, id, notFound, owned, success, transact } from './http.js';
import { canScore, withTeams } from './matches.js';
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

async function resolveByCode(rawCode) {
  const clean = codeParam.parse(rawCode);
  const query = id.safeParse(rawCode.trim()).success
    ? { _id: rawCode.trim() }
    : { $or: [{ code: clean }, { scorerCode: clean }] };
  const match = await withTeams(Match.findOne(query).populate('createdBy', 'name username')).lean();
  if (!match) notFound(`No match with code ${clean}. Check the code with the scorer.`);
  const isScorerCode = match.scorerCode === clean;
  return { match, isScorerCode, clean };
}

export function joinRouter() {
  const router = Router();
  router.get('/:code', async (req, res) => {
    const { match, isScorerCode } = await resolveByCode(req.params.code);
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

  router.post('/:code', async (req, res) => {
    const { role, teamId, claimGuestId } = z
      .object({
        role: z.enum(['viewer', 'player', 'coscorer']),
        teamId: id.optional(),
        claimGuestId: z.string().max(64).optional(),
      })
      .parse(req.body);
    const { match, isScorerCode } = await resolveByCode(req.params.code);

    if (role === 'viewer') {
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
    if (role === 'player' && !teamId && !claimGuestId) {
      throw new HttpError(422, 'Choose which team you are playing for.');
    }

    let reqType = role === 'coscorer' ? 'coscorer' : claimGuestId ? 'claim' : 'player';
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

export function requestsRouter() {
  const router = Router();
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

  router.post('/:id/approve', requireAuth, async (req, res) => {
    const reqId = id.parse(req.params.id);
    const updated = await transact(async (session) => {
      const request = await MatchRequest.findById(reqId).session(session);
      if (!request) notFound('We couldn’t find that request.');
      if (request.status !== 'pending') return request;
      const match = await Match.findById(request.matchId).session(session);
      if (!match) notFound('That match no longer exists.');
      if (!canScore(match, req.userId)) forbidden('Only a match scorer can approve requests.');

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
        const team = await Team.findById(request.teamId).session(session);
        if (team) {
          let rosterSlot = team.players.find((p) => owned(p.userId, request.userId));
          if (!rosterSlot) {
            team.players.push({
              userId: request.userId,
              role: requester?.playerRole || 'all-rounder',
            });
            await team.save({ session });
            rosterSlot = team.players.at(-1);
          }
          const side = owned(match.teamA, team._id)
            ? 'teamA'
            : owned(match.teamB, team._id)
              ? 'teamB'
              : null;
          if (side && match.lineup?.[side]) {
            const exists = match.lineup[side].some((p) => owned(p.userId, request.userId));
            if (!exists) {
              match.lineup[side].push({
                playerId: String(rosterSlot._id),
                userId: request.userId,
                name: requester?.name || 'Player',
                avatarUrl: requester?.avatarUrl || '',
                role: rosterSlot.role,
              });
              match.playersPerSide = Math.max(match.playersPerSide, match.lineup[side].length);
              await match.save({ session });
            }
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

  router.post('/:id/reject', requireAuth, async (req, res) => {
    const reqId = id.parse(req.params.id);
    const request = await MatchRequest.findById(reqId);
    if (!request) notFound('We couldn’t find that request.');
    const match = await Match.findById(request.matchId).lean();
    if (!match || !canScore(match, req.userId))
      forbidden('Only a match scorer can reject requests.');
    request.status = 'rejected';
    request.resolvedBy = req.userId;
    request.resolvedAt = new Date();
    await request.save();
    await req.app.locals.notify?.(request.userId, req.userId, 'request_rejected', {
      matchId: request.matchId,
      message: 'Your match request was declined',
      link: '/match/' + request.matchId,
    });
    success(res, request);
  });
  return router;
}

export function claimsRouter() {
  const router = Router();
  router.get('/suggestions', requireAuth, async (req, res) => {
    const account = await User.findById(req.userId).select('name city').lean();
    if (!account) return success(res, []);
    const [dismissed, pending, statsRows] = await Promise.all([
      GuestDismissal.find({ userId: req.userId }).lean(),
      MatchRequest.find({ userId: req.userId, type: 'claim', status: 'pending' }).lean(),
      MatchPlayerStats.find({ isGuest: true })
        .sort({ date: -1 })
        .limit(80)
        .populate({
          path: 'matchId',
          select: 'title code venue scheduledAt teamA teamB status',
          populate: [{ path: 'teamA teamB', select: 'name shortName' }],
        })
        .lean(),
    ]);
    const dismissedSet = new Set(dismissed.map((d) => `${d.matchId}:${d.playerId}`));
    const pendingSet = new Set(pending.map((p) => `${p.matchId}:${p.targetPlayerId}`));
    const suggestions = [];
    for (const row of statsRows) {
      if (!row.matchId) continue;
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

  router.post('/', requireAuth, async (req, res) => {
    const { matchId, playerId } = z
      .object({ matchId: id, playerId: z.string().min(1).max(64) })
      .parse(req.body);
    const match = await Match.findById(matchId).populate('teamA teamB', 'shortName').lean();
    if (!match) notFound('We couldn’t find that match.');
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
