import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config, isProduction } from './config.js';
import { PasswordReset, RefreshSession, User } from './models.js';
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

export function sessionFromToken(token) {
  return verify(token, 'access')?.sub ?? null;
}

export function optionalAuth(req, _res, next) {
  req.userId = sessionFromToken(req.cookies?.jp_access);
  next();
}

export async function requireAuth(req, _res, next) {
  if (!req.userId) throw new HttpError(401, 'Sign in to keep going.', 'SIGN_IN');
  req.user = await User.findOne({ _id: req.userId, deletedAt: null }).select('+isAdmin');
  if (!req.user) throw new HttpError(401, 'Sign in to keep going.', 'SIGN_IN');
  next();
}

function mintRefresh(userId) {
  return jwt.sign({ type: 'refresh' }, config.jwtSecret, {
    ...jwtOptions,
    subject: String(userId),
    jwtid: randomBytes(32).toString('base64url'),
    expiresIn: refreshLifetime,
  });
}

function setCookies(res, userId, refresh) {
  const access = jwt.sign({ type: 'access' }, config.jwtSecret, {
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

async function createSession(res, user) {
  const token = mintRefresh(user._id);
  await RefreshSession.create({
    userId: user._id,
    digest: digest(token),
    expiresAt: new Date(Date.now() + refreshLifetime * 1000),
  });
  setCookies(res, user._id, token);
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
const password = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .refine((value) => Buffer.byteLength(value) <= 72, 'Use no more than 72 bytes.');
const loginPassword = z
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

export function authRouter({ mailer, limits }) {
  const router = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: limits ? 25 : 1000,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new HttpError(429, 'Too many attempts. Try again in a few minutes.', 'RATE_LIMIT')),
  });
  router.post('/register', limiter, async (req, res) => {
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
        isAdmin: config.adminEmails.includes(ids.email),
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

  router.post('/login', limiter, async (req, res) => {
    const input = loginInput.parse(req.body);
    const fields = identityFields(input.identity || input.email || input.phone);
    const user = await User.findOne({ ...fields, deletedAt: null }).select(
      '+passwordHash +email +phone +isAdmin',
    );
    const invalid = '$2b$12$S7ZG.CGwwtY85XBFG4H9geExn2rfDKCkKvt7x0LuRsJouRqydWdX6';
    if (!(await bcrypt.compare(input.password, user?.passwordHash || invalid)) || !user)
      throw invalidLogin();
    await createSession(res, user);
    success(res, privateUser(user));
  });

  router.post('/refresh', async (req, res) => {
    const token = req.cookies.jp_refresh;
    const payload = verify(token, 'refresh');
    if (!payload) throw new HttpError(401, 'Your session expired. Sign in again.', 'SIGN_IN');
    const nextToken = mintRefresh(payload.sub);
    const rotated = await RefreshSession.findOneAndUpdate(
      { userId: payload.sub, digest: digest(token), expiresAt: { $gt: new Date() } },
      { digest: digest(nextToken), expiresAt: new Date(Date.now() + refreshLifetime * 1000) },
    );
    const user =
      rotated &&
      (await User.findOne({ _id: payload.sub, deletedAt: null }).select('+email +phone +isAdmin'));
    if (!user) throw new HttpError(401, 'Your session expired. Sign in again.', 'SIGN_IN');
    setCookies(res, user._id, nextToken);
    success(res, privateUser(user));
  });

  router.post('/logout', async (req, res) => {
    if (req.cookies.jp_refresh)
      await RefreshSession.deleteOne({ digest: digest(req.cookies.jp_refresh) });
    clearSession(res);
    success(res);
  });

  router.post('/forgot-password', limiter, async (req, res) => {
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

  router.post('/reset-password', limiter, async (req, res) => {
    const input = z.object({ token: z.string().length(43), password }).parse(req.body);
    const passwordHash = await bcrypt.hash(input.password, 12);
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
      await User.updateOne({ _id: reset.userId, deletedAt: null }, { passwordHash }, { session });
      await RefreshSession.deleteMany({ userId: reset.userId }, { session });
    });
    clearSession(res);
    success(res);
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
