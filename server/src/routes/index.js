import { Router } from 'express';
import mongoose from 'mongoose';
import { isProduction } from '../config/env.js';
import { hasCloud } from '../services/media.service.js';
import { notFound, success } from '../utils/httpError.js';
import { adminRouter } from './admin.routes.js';
import { authRouter } from './auth.routes.js';
import { homeRouter } from './home.routes.js';
import { leaderboardRouter, statsRouter } from './leaderboards.routes.js';
import { matchesRouter } from './matches.routes.js';
import { mediaRouter } from './media.routes.js';
import { momentsRouter } from './moments.routes.js';
import { notificationsRouter } from './notifications.routes.js';
import { claimsRouter, joinRouter, requestsRouter } from './requests.routes.js';
import { scoringRouter } from './scoring.routes.js';
import { searchRouter } from './search.routes.js';
import { teamsRouter } from './teams.routes.js';
import { tournamentsRouter } from './tournaments.routes.js';
import { usersRouter } from './users.routes.js';

export function apiRouter({ mailer, limiters }) {
  const api = Router();
  api.use(limiters.globalApi);
  api.get('/health', (_req, res) => {
    const dbConnected = mongoose.connection.readyState === 1;
    const payload = {
      status: dbConnected || !isProduction ? 'ready' : 'degraded',
      database: dbConnected ? 'connected' : 'disconnected',
      media: hasCloud ? 'cloudinary' : 'local',
    };
    if (isProduction && !dbConnected) {
      return res.status(503).json({ success: false, data: payload, error: null });
    }
    return success(res, payload);
  });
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
  return api;
}
