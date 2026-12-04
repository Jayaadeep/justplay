import { timingSafeEqual } from 'node:crypto';
import mongoose from 'mongoose';
import { ZodError, z } from 'zod';
import { config, isProduction } from './config.js';

export class HttpError extends Error {
  constructor(status, message, code = 'REQUEST_FAILED') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const id = z
  .string()
  .regex(/^[a-f\d]{24}$/i, 'Invalid ID.')
  .toLowerCase();
export const uuid = z.uuid();
export const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address.'));
export const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9(][0-9 ()-]{6,22}$/, 'Enter a valid phone number.')
  .transform((value) => value.replace(/[ ()-]/g, ''))
  .refine((value) => /^\+?\d{7,15}$/.test(value), 'Enter a valid phone number.');
export const text = (max, min = 0, minMessage) =>
  z
    .string()
    .normalize()
    .trim()
    .max(max)
    .min(min, minMessage)
    // eslint-disable-next-line no-control-regex -- Strip transport control characters from user-facing text.
    .transform((value) => value.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim())
    .pipe(z.string().min(min, minMessage));

function isAllowedCloudinaryUrl(value) {
  const cloudName = config.cloudinary.cloudName;
  if (!cloudName) return false;
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'res.cloudinary.com' &&
      parsed.pathname.startsWith('/' + cloudName + '/')
    );
  } catch {
    return false;
  }
}

export const cloudinaryUrl = z
  .string()
  .max(2048)
  .refine(isAllowedCloudinaryUrl, 'Media URL must belong to configured Cloudinary storage.');

export const imageUrl = z.union([
  cloudinaryUrl,
  z.literal(''),
  ...(isProduction ? [] : [z.string().regex(/^\/uploads\/[a-f0-9-]{36}\.(jpg|png|webp)$/)]),
  z.string().regex(/^\/demo\/[a-z0-9-]+\.(jpg|png|webp)$/),
]);
export const videoUrl = z.union([
  cloudinaryUrl,
  ...(isProduction ? [] : [z.string().regex(/^\/uploads\/[a-f0-9-]{36}\.(mp4|webm)$/)]),
  z.string().regex(/^\/demo\/[a-z0-9-]+\.(mp4|webm)$/),
]);
export const paging = {
  skip: z.coerce.number().int().min(0).max(10000).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(20),
};

export function success(res, data = null, status = 200) {
  return res.status(status).json({ success: true, data, error: null });
}

export function notFound(message = 'We couldn’t find that page.') {
  throw new HttpError(404, message, 'NOT_FOUND');
}

export function forbidden(message = 'You don’t have access to this action.') {
  throw new HttpError(403, message, 'FORBIDDEN');
}

export function errorHandler(error, _req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof ZodError) {
    const issues = error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    return res.status(422).json({
      success: false,
      data: null,
      error: {
        code: 'INVALID_INPUT',
        message: issues[0]?.message || 'Check the information you entered.',
        issues,
      },
    });
  }
  if (error.code === 11000)
    error = new HttpError(409, 'That value is already in use.', 'DUPLICATE');
  if (error.code === 'LIMIT_FILE_SIZE')
    error = new HttpError(413, 'That file is too large.', 'FILE_TOO_LARGE');
  if (error instanceof mongoose.Error.CastError)
    error = new HttpError(400, 'That ID isn’t valid.', 'INVALID_ID');
  const status = error.status >= 400 && error.status <= 599 ? error.status : 500;
  if (status === 500) console.error(error);
  return res.status(status).json({
    success: false,
    data: null,
    error: {
      code: error.code || 'SERVER_ERROR',
      message: status === 500 ? 'Something went wrong. Try again in a moment.' : error.message,
    },
  });
}

export const owned = (left, right) => String(left) === String(right);

export function safeTokenEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || !left || !right) return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function regexLiteral(input) {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function indexedSearchIds(Model, fields, query, baseFilter = {}, limit = 0) {
  const clean = String(query || '').trim();
  if (!clean) return [];
  const prefix = new RegExp('^' + regexLiteral(clean), 'i');
  const words = clean.match(/[a-z0-9]+/gi)?.join(' ') || '';
  const tasks = [
    Model.find({ ...baseFilter, $or: fields.map((field) => ({ [field]: prefix })) })
      .select('_id')
      .limit(limit || 0)
      .lean(),
  ];
  if (words) {
    tasks.push(
      Model.find({ ...baseFilter, $text: { $search: words } })
        .select('_id')
        .limit(limit || 0)
        .lean(),
    );
  }
  const results = await Promise.all(tasks);
  const seen = new Map();
  for (const list of results) {
    for (const row of list) {
      const k = String(row._id);
      if (!seen.has(k)) seen.set(k, row._id);
    }
  }
  return [...seen.values()];
}

export async function transact(callback) {
  return mongoose.connection.transaction(callback);
}
