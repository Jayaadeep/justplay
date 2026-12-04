import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import cors from 'cors';
import helmet from 'helmet';
import { config, isAllowedOrigin, isProduction, root } from './config/env.js';
import { optionalAuth } from './middleware/auth.middleware.js';
import { errorHandler } from './middleware/error.middleware.js';
import { createLimiters } from './middleware/rateLimit.middleware.js';
import { Moment } from './models/moment.model.js';
import { Tournament } from './models/tournament.model.js';
import { stubMailer } from './routes/auth.routes.js';
import { apiRouter } from './routes/index.js';
import { loadGame } from './routes/scoring.routes.js';
import { seoRouter } from './routes/seo.routes.js';
import { attachTournament, recordTournamentMatch } from './routes/tournaments.routes.js';
import { deleteMomentMedia, uploads } from './services/media.service.js';
import { createNotification } from './services/notification.service.js';
import { HttpError, notFound } from './utils/httpError.js';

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
  app.use('/api/v1', apiRouter({ mailer, limiters }));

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
