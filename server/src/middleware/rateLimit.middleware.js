import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { HttpError } from '../utils/httpError.js';

export function makeLimiter(enabled, { windowMs, max, message, keyGenerator }) {
  return rateLimit({
    windowMs,
    limit: enabled ? max : 10000,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (_req, _res, next) => next(new HttpError(429, message, 'RATE_LIMIT')),
  });
}

export function createLimiters(enabled) {
  return {
    globalApi: makeLimiter(enabled, {
      windowMs: 15 * 60 * 1000,
      max: 300,
      message: 'Too many requests. Try again in a few minutes.',
    }),
    login: makeLimiter(enabled, {
      windowMs: 15 * 60 * 1000,
      max: 15,
      message: 'Too many sign-in attempts. Try again in a few minutes.',
    }),
    register: makeLimiter(enabled, {
      windowMs: 60 * 60 * 1000,
      max: 5,
      message: 'Too many accounts created from this network. Try again in an hour.',
    }),
    forgotPassword: makeLimiter(enabled, {
      windowMs: 15 * 60 * 1000,
      max: 5,
      message: 'Too many password reset requests. Try again later.',
    }),
    resetPassword: makeLimiter(enabled, {
      windowMs: 15 * 60 * 1000,
      max: 10,
      message: 'Too many password reset attempts. Try again later.',
    }),
    refresh: makeLimiter(enabled, {
      windowMs: 15 * 60 * 1000,
      max: 60,
      message: 'Too many session refreshes. Sign in again shortly.',
    }),
    logout: makeLimiter(enabled, {
      windowMs: 15 * 60 * 1000,
      max: 30,
      message: 'Too many sign-out requests.',
    }),
    search: makeLimiter(enabled, {
      windowMs: 60 * 1000,
      max: 45,
      message: 'Too many searches. Slow down a bit.',
    }),
    joinCode: makeLimiter(enabled, {
      windowMs: 15 * 60 * 1000,
      max: 30,
      message: 'Too many match code lookups. Try again shortly.',
    }),
    teamJoin: makeLimiter(enabled, {
      windowMs: 15 * 60 * 1000,
      max: 15,
      message: 'Too many team code attempts. Try again shortly.',
    }),
    follow: makeLimiter(enabled, {
      windowMs: 15 * 60 * 1000,
      max: 90,
      message: 'Too many follow actions. Try again shortly.',
    }),
    comment: makeLimiter(enabled, {
      windowMs: 15 * 60 * 1000,
      max: 40,
      message: 'Too many comments. Slow down a bit.',
    }),
    like: makeLimiter(enabled, {
      windowMs: 15 * 60 * 1000,
      max: 120,
      message: 'Too many reactions. Try again shortly.',
    }),
    createTeam: makeLimiter(enabled, {
      windowMs: 60 * 60 * 1000,
      max: 15,
      message: 'Too many teams created recently.',
    }),
    createMatch: makeLimiter(enabled, {
      windowMs: 60 * 60 * 1000,
      max: 20,
      message: 'Too many matches created recently.',
    }),
    createMoment: makeLimiter(enabled, {
      windowMs: 60 * 60 * 1000,
      max: 20,
      message: 'Too many Moments uploaded recently.',
    }),
    momentView: makeLimiter(enabled, {
      windowMs: 60 * 1000,
      max: 30,
      keyGenerator: (req) => `${ipKeyGenerator(req.ip || '')}:${req.params.id || ''}`,
      message: 'Too many view events.',
    }),
    requests: makeLimiter(enabled, {
      windowMs: 15 * 60 * 1000,
      max: 60,
      message: 'Too many request actions. Try again shortly.',
    }),
  };
}
