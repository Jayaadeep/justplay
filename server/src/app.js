import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import cors from 'cors';
import helmet from 'helmet';
import { config, isAllowedOrigin, isProduction, root } from './config.js';
import { adminRouter } from './admin.js';
import { authRouter, optionalAuth, requireAuth, stubMailer } from './auth.js';
import { fuzzyMatchName } from './claimMatch.js';
import { createLimiters } from './limits.js';
import { deleteMomentMedia, mediaRouter, uploads } from './media.js';
import { Moment, momentsRouter } from './moments.js';
import { createNotification, notificationsRouter } from './notifications.js';
import { leaderboard, leaderInput, MatchPlayerStats, statsRouter } from './stats.js';
import {
  Tournament,
  attachTournament,
  recordTournamentMatch,
  tournamentsRouter,
} from './tournaments.js';
import { teamsRouter } from './teams.js';
import { loadGame, scoringRouter } from './scoring.js';
import {
  followMatch,
  matchesRouter,
  orderedLiveMatches,
  shortMatch,
  withTeams,
} from './matches.js';
import { Match, MatchRequest, MatchWatch, Team } from './matchModels.js';
import { User } from './models.js';
import { claimsRouter, joinRouter, requestsRouter } from './requests.js';
import { publicFields, usersRouter } from './users.js';
import {
  errorHandler,
  HttpError,
  indexedSearchIds,
  notFound,
  regexLiteral,
  success,
  text,
} from './http.js';

export function createApp({ mailer = stubMailer, limits = process.env.NODE_ENV !== 'test' } = {}) {
  const app = express();
  const limiters = createLimiters(limits);
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(compression());
  app.use(
    helmet({
      contentSecurityPolicy: isProduction
        ? {
            directives: {
              'default-src': ["'self'"],
              'connect-src': [
                "'self'",
                config.clientOrigin,
                'https://api.cloudinary.com',
                'https://res.cloudinary.com',
              ],
              'img-src': ["'self'", 'data:', 'blob:', 'https:'],
              'media-src': ["'self'", 'blob:', 'https:'],
              'frame-ancestors': ["'none'"],
              'form-action': ["'self'"],
            },
          }
        : false,
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(
    cors({
      origin: (origin, callback) => callback(null, !origin || isAllowedOrigin(origin)),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '128kb' }));
  app.use((req, _res, next) => {
    req.body ??= {};
    next();
  });
  app.use(cookieParser());
  app.use((req, _res, next) => {
    const origin = req.get('origin');
    if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !isAllowedOrigin(origin)) {
      return next(
        new HttpError(403, 'This site can’t make changes to Just Play.', 'INVALID_ORIGIN'),
      );
    }
    next();
  });
  app.use(optionalAuth);
  if (!isProduction)
    app.use('/uploads', express.static(uploads, { immutable: true, maxAge: '30d' }));

  const api = express.Router();
  api.use(limiters.globalApi);
  api.get('/health', (_req, res) => success(res, { status: 'ready' }));
  app.locals.mailer = mailer;
  app.locals.deleteMomentMedia = deleteMomentMedia;
  api.use('/auth', authRouter({ mailer, limiters }));
  api.use('/users', usersRouter({ limiters }));
  api.use('/media', mediaRouter());
  api.use('/teams', teamsRouter({ limiters }));
  app.locals.matchState = loadGame;
  app.locals.momentCount = (matchId) => Moment.countDocuments({ matchId, isHidden: { $ne: true } });
  app.locals.teamInTournament = (teamId, session) =>
    Tournament.exists({ teams: teamId }).session(session);
  app.locals.attachTournament = attachTournament;
  app.locals.recordTournamentMatch = recordTournamentMatch;
  app.locals.notify = (userId, actorId, type, extra) =>
    createNotification(app, userId, actorId, type, extra);

  api.use('/stats', statsRouter());
  api.get('/leaderboard', async (req, res) =>
    success(
      res,
      await leaderboard({
        ...leaderInput.parse(req.query),
        userId: req.userId,
        timeZone: req.get('x-time-zone'),
      }),
    ),
  );
  api.use('/tournaments', tournamentsRouter());
  api.use('/moments', momentsRouter({ limiters }));
  api.use('/notifications', notificationsRouter());
  api.use('/join', joinRouter({ limiters }));
  api.use('/requests', requestsRouter({ limiters }));
  api.use('/claims', claimsRouter({ limiters }));
  api.use('/admin', adminRouter());
  api.post('/follow/match/:id', limiters.follow, requireAuth, (req, res) =>
    followMatch(req, res, true),
  );
  api.delete('/follow/match/:id', limiters.follow, requireAuth, (req, res) =>
    followMatch(req, res, false),
  );

  api.get('/search', limiters.search, async (req, res) => {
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

  api.get('/home', async (req, res) => {
    const user = req.userId
      ? await User.findById(req.userId).select('name username city').lean()
      : null;
    const city = user?.city || '';
    const visibility = req.userId
      ? { $or: [{ visibility: 'public' }, { scorers: req.userId }] }
      : { visibility: 'public' };

    const [liveOrdered, countsTuple] = await Promise.all([
      orderedLiveMatches(req.userId, city, 12),
      Promise.all([
        Match.countDocuments({ ...visibility, status: { $in: ['live', 'innings-break'] } }),
        Match.countDocuments({ ...visibility, status: 'upcoming' }),
        Match.countDocuments({ ...visibility, status: { $in: ['completed', 'abandoned'] } }),
        city
          ? Match.countDocuments({
              ...visibility,
              status: { $in: ['live', 'innings-break'] },
              city: new RegExp('^' + regexLiteral(city) + '$', 'i'),
            })
          : Promise.resolve(0),
      ]),
    ]);

    const [liveCount, upcomingCount, completedCount, nearMeLiveCount] = countsTuple;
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
      counts: {
        live: liveCount,
        upcoming: upcomingCount,
        completed: completedCount,
        nearMeLive: nearMeLiveCount,
        hasInternational: false,
      },
      pendingRequestsCount,
      claimSuggestionsCount,
    });
  });

  api.use('/matches', matchesRouter({ limiters }), scoringRouter());
  api.use((_req, _res) => notFound('That API route doesn’t exist.'));
  app.use('/api/v1', api);
  const clientDist = join(root, 'client/dist');
  if (isProduction && existsSync(join(clientDist, 'index.html'))) {
    app.use(express.static(clientDist));
    app.get(/^\/(?!api\/|uploads\/|socket\.io\/).*/, (_req, res) =>
      res.sendFile(join(clientDist, 'index.html')),
    );
  }
  app.use((_req, _res) => notFound());
  app.use(errorHandler);
  return app;
}
