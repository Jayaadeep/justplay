import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config, isProduction } from './config.js';
import { EmailVerification, PasswordReset, RefreshSession, User } from './models.js';
import { email, HttpError, phone, success, text, transact } from './http.js';

const accessLifetime = 15 * 60;
const refreshLifetime = 7 * 24 * 60 * 60;
const jwtOptions = { issuer: 'just-play', algorithm: 'HS256' };
const digest = (value) => createHash('sha256').update(value).digest('hex');

function verify(token, type) {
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

function mintRefresh(userId, tv = 0) {
  return jwt.sign({ type: 'refresh', tv }, config.jwtSecret, {
    ...jwtOptions,
    subject: String(userId),
    jwtid: randomBytes(32).toString('base64url'),
    expiresIn: refreshLifetime,
  });
}

function setCookies(res, userId, refresh, tv = 0) {
  const access = jwt.sign({ type: 'access', tv }, config.jwtSecret, {
    ...jwtOptions,
    subject: String(userId),
    expiresIn: accessLifetime,
  });
  res.cookie('jp_access', access, { ...config.cookies, path: '/', maxAge: accessLifetime * 1000 });
  res.cookie('jp_refresh', refresh, {
    ...config.cookies,
    path: '/api/v1/auth',
    maxAge: refreshLifetime * 1000,
  });
}

export function clearSession(res) {
  res.clearCookie('jp_access', { ...config.cookies, path: '/' });
  res.clearCookie('jp_refresh', { ...config.cookies, path: '/api/v1/auth' });
}

export async function createSession(res, user) {
  const tv = user.tokenVersion ?? 0;
  const token = mintRefresh(user._id, tv);
  await RefreshSession.create({
    userId: user._id,
    digest: digest(token),
    expiresAt: new Date(Date.now() + refreshLifetime * 1000),
  });
  setCookies(res, user._id, token, tv);
}

export function publicUser(user) {
  return {
    _id: user._id,
    name: user.name,
    username: user.username,
    avatarUrl: user.avatarUrl,
    city: user.city,
    bio: user.bio,
    playerRole: user.playerRole,
    followersCount: user.followersCount,
    followingCount: user.followingCount,
  };
}

export function privateUser(user) {
  return {
    ...publicUser(user),
    email: user.email,
    phone: user.phone,
    profileComplete: user.profileComplete,
    preferences: user.preferences,
    isAdmin: Boolean(user.isAdmin),
  };
}

const identity = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const schema = value.includes('@') ? email : phone;
    const parsed = schema.safeParse(value);
    if (parsed.success) return parsed.data;
    ctx.addIssue({
      code: 'custom',
      message: value.includes('@')
        ? 'Enter a valid email address.'
        : 'Enter a valid email address or phone number.',
    });
    return z.NEVER;
  });
export const password = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .refine((value) => Buffer.byteLength(value) <= 72, 'Use no more than 72 bytes.');
export const loginPassword = z
  .string()
  .min(1)
  .refine((value) => Buffer.byteLength(value) <= 72, 'The password is too long.');
const registerInput = z
  .object({
    name: text(60, 2, 'Use at least 2 characters for your name.'),
    identity: identity.optional(),
    email: email.optional(),
    phone: phone.optional(),
    password,
  })
  .refine((body) => body.identity || body.email || body.phone, {
    path: ['identity'],
    message: 'Enter an email address or phone number.',
  });
const loginInput = z
  .object({
    identity: identity.optional(),
    email: email.optional(),
    phone: phone.optional(),
    password: loginPassword,
  })
  .refine((body) => body.identity || body.email || body.phone, {
    path: ['identity'],
    message: 'Enter your email address or phone number.',
  });
const invalidLogin = () =>
  new HttpError(401, 'That email, phone, or password doesn’t match.', 'BAD_CREDENTIALS');

function identityFields(value) {
  return value.includes('@') ? { email: value } : { phone: value };
}

export function authRouter({ mailer, limiters }) {
  const router = Router();
  const noop = (_req, _res, next) => next();
  const l = limiters || {};
  router.post('/register', l.register || noop, async (req, res) => {
    const input = registerInput.parse(req.body);
    const ids = input.identity ? identityFields(input.identity) : {};
    if (input.email) ids.email = input.email;
    if (input.phone) ids.phone = input.phone;
    const prefix =
      input.name
        .normalize('NFD')
        .replace(/[^a-z0-9]/gi, '')
        .toLowerCase()
        .slice(0, 20) || 'player';
    let user;
    try {
      user = await User.create({
        ...ids,
        name: input.name,
        username: prefix + '_' + randomBytes(4).toString('hex'),
        passwordHash: await bcrypt.hash(input.password, 12),
      });
    } catch (error) {
      if (error.code === 11000 && (error.keyPattern?.email || error.keyPattern?.phone)) {
        throw new HttpError(
          409,
          'An account with that email or phone already exists.',
          'DUPLICATE',
        );
      }
      throw error;
    }
    await createSession(res, user);
    success(res, privateUser(user), 201);
  });

  router.post('/login', l.login || noop, async (req, res) => {
    const input = loginInput.parse(req.body);
    const fields = identityFields(input.identity || input.email || input.phone);
    const user = await User.findOne({ ...fields, deletedAt: null }).select(
      '+passwordHash +email +phone +isAdmin tokenVersion',
    );
    const invalid = '$2b$12$S7ZG.CGwwtY85XBFG4H9geExn2rfDKCkKvt7x0LuRsJouRqydWdX6';
    if (!(await bcrypt.compare(input.password, user?.passwordHash || invalid)) || !user)
      throw invalidLogin();
    await createSession(res, user);
    success(res, privateUser(user));
  });

  router.post('/refresh', l.refresh || noop, async (req, res) => {
    const token = req.cookies.jp_refresh;
    const payload = verify(token, 'refresh');
    if (!payload) throw new HttpError(401, 'Your session expired. Sign in again.', 'SIGN_IN');
    const user = await User.findOne({ _id: payload.sub, deletedAt: null }).select(
      '+email +phone +isAdmin tokenVersion',
    );
    if (!user || (user.tokenVersion ?? 0) !== (payload.tv ?? 0)) {
      clearSession(res);
      throw new HttpError(401, 'Your session expired. Sign in again.', 'SIGN_IN');
    }
    const nextToken = mintRefresh(user._id, user.tokenVersion ?? 0);
    const rotated = await RefreshSession.findOneAndUpdate(
      { userId: user._id, digest: digest(token), expiresAt: { $gt: new Date() } },
      { digest: digest(nextToken), expiresAt: new Date(Date.now() + refreshLifetime * 1000) },
    );
    if (!rotated) {
      // Refresh-token reuse or revoked session: invalidate all sessions for this account.
      await transact(async (session) => {
        await RefreshSession.deleteMany({ userId: user._id }, { session });
        await User.updateOne({ _id: user._id }, { $inc: { tokenVersion: 1 } }, { session });
      });
      req.app.locals.disconnectUser?.(user._id);
      clearSession(res);
      throw new HttpError(401, 'Your session expired. Sign in again.', 'SIGN_IN');
    }
    setCookies(res, user._id, nextToken, user.tokenVersion ?? 0);
    success(res, privateUser(user));
  });

  router.post('/logout', l.logout || noop, async (req, res) => {
    const uid = req.userId;
    if (req.cookies.jp_refresh)
      await RefreshSession.deleteOne({ digest: digest(req.cookies.jp_refresh) });
    if (uid) req.app.locals.disconnectUser?.(uid);
    clearSession(res);
    success(res);
  });

  router.post('/logout-all', l.logout || noop, requireAuth, async (req, res) => {
    await transact(async (session) => {
      await RefreshSession.deleteMany({ userId: req.userId }, { session });
      await User.updateOne({ _id: req.userId }, { $inc: { tokenVersion: 1 } }, { session });
    });
    req.app.locals.disconnectUser?.(req.userId);
    clearSession(res);
    success(res);
  });

  router.post('/forgot-password', l.forgotPassword || noop, async (req, res) => {
    const input = z.object({ email }).parse(req.body);
    const user = await User.findOne({ email: input.email, deletedAt: null });
    if (user) {
      const token = randomBytes(32).toString('base64url');
      await PasswordReset.findOneAndUpdate(
        { userId: user._id },
        {
          digest: digest(token),
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        },
        { upsert: true },
      );
      const link = new URL('/reset-password?token=' + token, config.publicOrigin).href;
      await mailer({ email: input.email, link });
    }
    success(res, { message: 'If that email has an account, a reset link is on its way.' });
  });

  router.post('/reset-password', l.resetPassword || noop, async (req, res) => {
    const input = z.object({ token: z.string().length(43), password }).parse(req.body);
    const passwordHash = await bcrypt.hash(input.password, 12);
    let resetUserId = null;
    await transact(async (session) => {
      const reset = await PasswordReset.findOneAndDelete(
        {
          digest: digest(input.token),
          expiresAt: { $gt: new Date() },
        },
        { session },
      );
      if (!reset)
        throw new HttpError(410, 'That link has expired or already been used.', 'RESET_EXPIRED');
      resetUserId = reset.userId;
      await User.updateOne(
        { _id: reset.userId, deletedAt: null },
        { $set: { passwordHash }, $inc: { tokenVersion: 1 } },
        { session },
      );
      await RefreshSession.deleteMany({ userId: reset.userId }, { session });
    });
    if (resetUserId) req.app.locals.disconnectUser?.(resetUserId);
    clearSession(res);
    success(res);
  });

  router.post('/verify-email', l.resetPassword || noop, async (req, res) => {
    const { token } = z.object({ token: z.string().length(43) }).parse(req.body);
    const updatedUser = await transact(async (session) => {
      const record = await EmailVerification.findOneAndDelete(
        { digest: digest(token), expiresAt: { $gt: new Date() } },
        { session },
      );
      if (!record)
        throw new HttpError(410, 'That link has expired or already been used.', 'RESET_EXPIRED');
      const user = await User.findOneAndUpdate(
        { _id: record.userId, deletedAt: null },
        { $set: { email: record.email } },
        { new: true, session },
      ).select('+email +phone +isAdmin');
      if (!user) throw new HttpError(404, 'Account not found.', 'NOT_FOUND');
      return user;
    });
    success(res, privateUser(updatedUser));
  });
  return router;
}

export async function stubMailer({ email: to, link }) {
  if (config.mailer.resendKey) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + config.mailer.resendKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.mailer.from,
        to: [to],
        subject: 'Reset your Just Play password',
        text: 'Use this link within 30 minutes to reset your Just Play password: ' + link,
      }),
    });
    if (!response.ok) throw new HttpError(502, 'Couldn’t send reset email. Try again in a moment.');
    return;
  }
  if (config.mailer.webhookUrl) {
    const response = await fetch(config.mailer.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: to, link }),
    });
    if (!response.ok) throw new HttpError(502, 'Couldn’t send reset email. Try again in a moment.');
    return;
  }
  if (!isProduction) {
    console.info('Password reset link (development mailer):', link);
    return;
  }
  throw new HttpError(503, 'Password reset email is not configured on this server.');
}
