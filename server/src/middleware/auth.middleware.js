import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { User } from '../models/user.model.js';
import { HttpError } from '../utils/httpError.js';

const jwtOptions = { issuer: 'just-play', algorithm: 'HS256' };

export function verify(token, type) {
  try {
    const payload = jwt.verify(token, config.jwtSecret, {
      issuer: jwtOptions.issuer,
      algorithms: ['HS256'],
    });
    if (payload.type === type) return payload;
  } catch {
    // A missing, malformed, or expired token is treated as a signed-out session.
  }
  return null;
}

export function verifyAccessToken(token) {
  return verify(token, 'access');
}

export function sessionFromToken(token) {
  return verify(token, 'access')?.sub ?? null;
}

export function optionalAuth(req, _res, next) {
  const payload = verify(req.cookies?.jp_access, 'access');
  req.userId = payload?.sub ?? null;
  req.tokenVersion = payload?.tv ?? 0;
  next();
}

export async function requireAuth(req, _res, next) {
  if (!req.userId) throw new HttpError(401, 'Sign in to keep going.', 'SIGN_IN');
  req.user = await User.findOne({ _id: req.userId, deletedAt: null }).select(
    '+isAdmin tokenVersion',
  );
  if (!req.user || (req.user.tokenVersion ?? 0) !== (req.tokenVersion ?? 0)) {
    throw new HttpError(401, 'Sign in to keep going.', 'SIGN_IN');
  }
  next();
}

export function requireAdmin(req, _res, next) {
  if (!req.user?.isAdmin) {
    throw new HttpError(403, 'Administrator access required.', 'FORBIDDEN');
  }
  next();
}
