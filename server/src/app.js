import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import cors from 'cors';
import helmet from 'helmet';
import { config, isAllowedOrigin, isProduction, root } from './config.js';
import { adminRouter } from './admin.js';
import { authRouter, optionalAuth, stubMailer } from './auth.js';
import { homeRouter } from './home.js';
import { errorHandler, HttpError, notFound, success } from './http.js';
import { createLimiters } from './limits.js';
import { matchesRouter } from './matches.js';
import { deleteMomentMedia, mediaRouter, uploads } from './media.js';
import { Moment, momentsRouter } from './moments.js';
import { createNotification, notificationsRouter } from './notifications.js';
import { claimsRouter, joinRouter, requestsRouter } from './requests.js';
import { loadGame, scoringRouter } from './scoring.js';
import { searchRouter } from './search.js';
import { seoRouter } from './seo.js';
import { leaderboardRouter, statsRouter } from './stats.js';
import { teamsRouter } from './teams.js';
import {
  Tournament,
  attachTournament,
  recordTournamentMatch,
  tournamentsRouter,
} from './tournaments.js';
import { usersRouter } from './users.js';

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

  app.locals.mailer = mailer;
  app.locals.deleteMomentMedia = deleteMomentMedia;
  app.locals.matchState = loadGame;
  app.locals.momentCount = (matchId) => Moment.countDocuments({ matchId, isHidden: { $ne: true } });
  app.locals.teamInTournament = (teamId, session) =>
    Tournament.exists({ teams: teamId }).session(session);
  app.locals.attachTournament = attachTournament;
  app.locals.recordTournamentMatch = recordTournamentMatch;
  app.locals.notify = (userId, actorId, type, extra) =>
    createNotification(app, userId, actorId, type, extra);

  app.use(seoRouter({ limiters }));

  const api = express.Router();
  api.use(limiters.globalApi);
  api.get('/health', (_req, res) => success(res, { status: 'ready' }));
  api.use('/auth', authRouter({ mailer, limiters }));
  api.use('/users', usersRouter({ limiters }));
  api.use('/media', mediaRouter());
  api.use('/teams', teamsRouter({ limiters }));
  api.use('/stats', statsRouter());
  api.use('/leaderboard', leaderboardRouter());
  api.use('/tournaments', tournamentsRouter());
  api.use('/moments', momentsRouter({ limiters }));
  api.use('/notifications', notificationsRouter());
  api.use('/join', joinRouter({ limiters }));
  api.use('/requests', requestsRouter({ limiters }));
  api.use('/claims', claimsRouter({ limiters }));
  api.use('/admin', adminRouter());
  api.use('/search', searchRouter({ limiters }));
  api.use('/home', homeRouter());
  api.use('/matches', matchesRouter({ limiters }), scoringRouter());
  api.use((_req, _res) => notFound('That API route doesn’t exist.'));
  app.use('/api/v1', api);

  const clientDist = join(root, 'client/dist');
  const indexHtmlPath = join(clientDist, 'index.html');
  if (isProduction && existsSync(indexHtmlPath)) {
    app.use(express.static(clientDist));
    app.get(/^\/(?!api\/|uploads\/|socket\.io\/).*/, (_req, res) => res.sendFile(indexHtmlPath));
  }
  app.use((_req, _res) => notFound());
  app.use(errorHandler);
  return app;
}
