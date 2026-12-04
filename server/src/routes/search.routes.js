import { Router } from 'express';
import { Match } from '../models/match.model.js';
import { Team } from '../models/team.model.js';
import { Tournament } from '../models/tournament.model.js';
import { User } from '../models/user.model.js';
import { success } from '../utils/httpError.js';
import { indexedSearchIds, text } from '../utils/validators.js';
import { shortMatch, withTeams } from './matches.routes.js';
import { publicFields } from './users.routes.js';

const noop = (_req, _res, next) => next();

export function searchRouter({ limiters = {} } = {}) {
  const router = Router();

  router.get('/', limiters.search || noop, async (req, res) => {
    const q = text(80, 2).parse(req.query.q || '');
    const cleanUserQ = q.replace(/^@/, '').trim();
    const cleanCode = q.replace(/\s+/g, '').toUpperCase();
    const isCode = /^[A-HJ-NP-Z2-9]{6}$/.test(cleanCode);
    const visibility = req.userId
      ? { $or: [{ visibility: 'public' }, { scorers: req.userId }] }
      : { visibility: 'public' };

    const [codeMatch, teamIds, playerIds, tournamentIds] = await Promise.all([
      isCode
        ? withTeams(Match.findOne({ ...visibility, code: cleanCode }))
            .select(shortMatch)
            .lean()
        : Promise.resolve(null),
      indexedSearchIds(Team, ['name', 'shortName', 'city'], q, {}, 5),
      indexedSearchIds(User, ['name', 'username', 'city'], cleanUserQ, { deletedAt: null }, 5),
      indexedSearchIds(Tournament, ['name', 'city'], q, {}, 4),
    ]);
    const [teams, players, tournaments] = await Promise.all([
      teamIds.length
        ? Team.find({ _id: { $in: teamIds.slice(0, 5) } })
            .select('name shortName city')
            .lean()
        : Promise.resolve([]),
      playerIds.length
        ? User.find({ _id: { $in: playerIds.slice(0, 5) }, deletedAt: null })
            .select(publicFields)
            .lean()
        : Promise.resolve([]),
      tournamentIds.length
        ? Tournament.find({ _id: { $in: tournamentIds.slice(0, 4) } })
            .select('name format city')
            .lean()
        : Promise.resolve([]),
    ]);
    success(res, { codeMatch, teams, players, tournaments });
  });

  return router;
}
