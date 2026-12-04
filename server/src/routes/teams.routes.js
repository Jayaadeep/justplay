import { Router } from 'express';
import { z } from 'zod';
import { playerRoles } from '@just-play/cricket';
import { requireAuth } from '../middleware/auth.middleware.js';
import { Match } from '../models/match.model.js';
import { Team } from '../models/team.model.js';
import { User } from '../models/user.model.js';
import { uniqueCode } from '../services/matchCode.service.js';
import { forbidden, HttpError, notFound, success } from '../utils/httpError.js';
import {
  id,
  imageUrl,
  indexedSearchIds,
  owned,
  paging,
  text,
  transact,
} from '../utils/validators.js';
import { publicFields } from './users.routes.js';

export const teamIdentity = 'name shortName logoUrl city createdBy';
const teamInput = z.object({
  name: text(70, 2),
  shortName: text(5, 2).transform((value) => value.toUpperCase()),
  city: text(80, 2),
  logoUrl: imageUrl.optional(),
});
const role = z.enum(playerRoles);
const rosterInput = z.union([
  z.object({ userId: id, role: role.optional() }),
  z.object({ guestName: text(70, 2), role: role.optional() }),
]);
const withRoster = (query) => query.populate('players.userId', publicFields);

export async function getOwnedTeam(value, userId) {
  const team = await Team.findById(id.parse(value));
  if (!team) notFound('We couldn’t find that team.');
  if (!owned(team.createdBy, userId)) forbidden('Only the team owner can edit the roster.');
  return team;
}

function stripInviteForNonOwner(team, userId) {
  if (!team) return team;
  const { inviteCode, ...rest } = team;
  return userId && owned(team.createdBy, userId) ? { ...rest, inviteCode } : rest;
}

export function teamsRouter({ limiters } = {}) {
  const router = Router();
  const noop = (_req, _res, next) => next();
  const l = limiters || {};
  router.get('/mine', requireAuth, async (req, res) => {
    const teams = await Team.find({
      $or: [{ createdBy: req.userId }, { 'players.userId': req.userId }],
    })
      .select(teamIdentity + ' players inviteCode')
      .sort({ name: 1, _id: 1 })
      .lean();
    success(
      res,
      teams.map(({ players, inviteCode, ...team }) => {
        const isOwner = owned(team.createdBy, req.userId);
        return {
          ...team,
          ...(isOwner ? { inviteCode } : {}),
          rosterSize: players.length,
          isOwner,
        };
      }),
    );
  });

  router.post('/join', l.teamJoin || noop, requireAuth, async (req, res) => {
    const code = z
      .string()
      .trim()
      .transform((v) => v.replace(/\s+/g, '').toUpperCase())
      .refine((v) => v.length >= 4 && v.length <= 24, 'Enter a valid team code.')
      .parse(req.body?.code);
    const found = await Team.findOne({ inviteCode: code })
      .select('_id createdBy players.userId')
      .lean();
    if (!found) notFound(`No team found with code ${code}.`);
    const already = found.players.some((p) => owned(p.userId, req.userId));
    if (already) {
      const current = await withRoster(Team.findById(found._id)).lean();
      return success(res, stripInviteForNonOwner(current, req.userId));
    }
    const account = await User.findById(req.userId).select('playerRole').lean();
    const updated = await withRoster(
      Team.findOneAndUpdate(
        {
          _id: found._id,
          'players.59': { $exists: false },
          'players.userId': { $ne: req.userId },
        },
        {
          $push: {
            players: { userId: req.userId, role: account?.playerRole || 'all-rounder' },
          },
        },
        { new: true },
      ),
    ).lean();
    if (!updated) {
      throw new HttpError(409, 'The team roster is full (60 players max).', 'ROSTER_FULL');
    }
    success(res, stripInviteForNonOwner(updated, req.userId));
  });

  router.get('/', l.search || noop, async (req, res) => {
    const { q, mine, skip, limit } = z
      .object({ q: text(80).optional(), mine: z.enum(['true', 'false']).optional(), ...paging })
      .parse(req.query);
    if (mine === 'true' && !req.userId) return success(res, []);
    const filters = [];
    if (mine === 'true')
      filters.push({ $or: [{ createdBy: req.userId }, { 'players.userId': req.userId }] });
    if (q) {
      const matchedIds = await indexedSearchIds(
        Team,
        ['name', 'shortName', 'city'],
        q,
        filters.length ? { $and: filters } : {},
      );
      filters.push({ _id: { $in: matchedIds } });
    }
    const teams = await Team.find(filters.length ? { $and: filters } : {})
      .select(teamIdentity + ' players')
      .sort({ name: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean();
    success(
      res,
      teams.map(({ players, ...team }) => ({ ...team, rosterSize: players.length })),
    );
  });
  router.post('/', l.createTeam || noop, requireAuth, async (req, res) => {
    const input = teamInput.parse(req.body);
    const inviteCode = await uniqueCode(Team, 'inviteCode');
    success(res, await Team.create({ ...input, inviteCode, createdBy: req.userId }), 201);
  });
  router.get('/:id', async (req, res) => {
    const team = await withRoster(Team.findById(id.parse(req.params.id))).lean();
    if (!team) notFound('We couldn’t find that team.');
    success(res, stripInviteForNonOwner(team, req.userId));
  });
  router.post('/:id/invite-code/rotate', requireAuth, async (req, res) => {
    const team = await getOwnedTeam(req.params.id, req.userId);
    team.inviteCode = await uniqueCode(Team, 'inviteCode');
    await team.save();
    success(res, { inviteCode: team.inviteCode });
  });
  router.patch('/:id', requireAuth, async (req, res) => {
    const team = await getOwnedTeam(req.params.id, req.userId);
    team.set(teamInput.partial().parse(req.body));
    success(res, await team.save());
  });
  router.delete('/:id', requireAuth, async (req, res) => {
    const team = await getOwnedTeam(req.params.id, req.userId);
    await transact(async (session) => {
      const used = await Match.exists({ $or: [{ teamA: team._id }, { teamB: team._id }] }).session(
        session,
      );
      const usedByTournament = await req.app.locals.teamInTournament?.(team._id, session);
      if (used || usedByTournament)
        throw new HttpError(409, 'This team is part of a match or tournament.');
      await Team.deleteOne({ _id: team._id }, { session });
    });
    success(res);
  });
  router.post('/:id/players', requireAuth, async (req, res) => {
    const team = await getOwnedTeam(req.params.id, req.userId);
    const player = rosterInput.parse(req.body);
    if (player.userId) {
      const account = await User.findOne({ _id: player.userId, deletedAt: null })
        .select('playerRole')
        .lean();
      if (!account) notFound('We couldn’t find that player.');
      player.role ||= account.playerRole;
    }
    player.role ||= 'all-rounder';
    const limit = { 'players.59': { $exists: false } };
    if (player.userId) limit['players.userId'] = { $ne: player.userId };
    const updated = await withRoster(
      Team.findOneAndUpdate(
        { _id: team._id, ...limit },
        { $push: { players: player } },
        { new: true },
      ),
    ).lean();
    if (!updated)
      throw new HttpError(409, 'The roster is full or that player is already on the team.');
    success(res, updated, 201);
  });
  router.patch('/:id/players/:playerId', requireAuth, async (req, res) => {
    const team = await getOwnedTeam(req.params.id, req.userId);
    const playerId = id.parse(req.params.playerId);
    const update = z
      .object({ role: role.optional(), guestName: text(70, 2).optional() })
      .parse(req.body);
    const player = team.players.id(playerId);
    if (!player) notFound('That player isn’t on the roster.');
    if (update.role) player.role = update.role;
    if (update.guestName && !player.userId) player.guestName = update.guestName;
    await team.save();
    success(res, await withRoster(Team.findById(team._id)).lean());
  });
  router.delete('/:id/players/:playerId', requireAuth, async (req, res) => {
    const team = await getOwnedTeam(req.params.id, req.userId);
    const playerId = id.parse(req.params.playerId);
    if (!team.players.id(playerId)) notFound('That player isn’t on the roster.');
    success(
      res,
      await withRoster(
        Team.findByIdAndUpdate(team._id, { $pull: { players: { _id: playerId } } }, { new: true }),
      ).lean(),
    );
  });
  return router;
}
