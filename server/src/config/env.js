import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

export const root = fileURLToPath(new URL('../../../', import.meta.url));
export const isProduction = process.env.NODE_ENV === 'production';
const crossSiteCookies = process.env.COOKIE_CROSS_SITE === 'true';

if (isProduction && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) {
  throw new Error('JWT_SECRET must have at least 32 characters in production.');
}

export const config = {
  port: Number(process.env.PORT || 4000),
  database: process.env.MONGODB_URI,
  jwtSecret: process.env.JWT_SECRET || randomBytes(48).toString('hex'),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  publicOrigin: process.env.PUBLIC_ORIGIN || 'http://localhost:5173',
  trustProxy: Number(process.env.TRUST_PROXY || 0),
  leaderboardMinOvers:
    process.env.LEADERBOARD_MIN_OVERS !== undefined && process.env.LEADERBOARD_MIN_OVERS !== ''
      ? Number(process.env.LEADERBOARD_MIN_OVERS)
      : 5,
  leaderboardMinRegisteredPerSide:
    process.env.LEADERBOARD_MIN_REGISTERED_PER_SIDE !== undefined &&
    process.env.LEADERBOARD_MIN_REGISTERED_PER_SIDE !== ''
      ? Number(process.env.LEADERBOARD_MIN_REGISTERED_PER_SIDE)
      : 0,
  cookies: {
    httpOnly: true,
    secure: isProduction || crossSiteCookies,
    sameSite: crossSiteCookies ? 'none' : 'lax',
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
    preset: process.env.CLOUDINARY_UPLOAD_PRESET,
  },
  mailer: {
    resendKey: process.env.RESEND_API_KEY,
    from: process.env.MAIL_FROM || 'Just Play <no-reply@justplay.app>',
    webhookUrl: process.env.MAIL_WEBHOOK_URL,
  },
};

const configuredOrigins = new Set([
  new URL(config.clientOrigin).origin,
  new URL(config.publicOrigin).origin,
]);
const devPorts = new Set(['5173', '4173', String(config.port)]);
const privateHost =
  /^(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

/** Check whether a request Origin belongs to the app or a local dev/preview server. */
export function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (configuredOrigins.has(origin)) return true;
  if (isProduction) return false;
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && privateHost.test(url.hostname) && devPorts.has(url.port);
  } catch {
    return false;
  }
}
