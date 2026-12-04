import { Router } from 'express';
import { z } from 'zod';
import { playerRoles } from '@just-play/cricket';
import { Follow, RefreshSession, User } from './models.js';
import { clearSession, privateUser, publicUser, requireAuth } from './auth.js';
import {
  HttpError,
  id,
  notFound,
  owned,
  paging,
  regexLiteral,
  success,
  text,
  transact,
  imageUrl,
} from './http.js';

export const publicFields =
  'name username avatarUrl bio city playerRole followersCount followingCount';
export const profileInput = z.object({
  name: text(60, 2).optional(),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,28}$/, 'Use 3 to 28 letters, numbers, or underscores.')
    .optional(),
  bio: text(240).optional(),
  city: text(80).optional(),
  avatarUrl: imageUrl.optional(),
  playerRole: z.enum(playerRoles).optional(),
  profileComplete: z.literal(true).optional(),
  preferences: z
    .object({ notifications: z.boolean().optional(), publicMatches: z.boolean().optional() })
    .optional(),
});

export function usersRouter() {
  const router = Router();
  router.get('/me', requireAuth, async (req, res) => {
    const user = await User.findById(req.userId).select('+email +phone +isAdmin');
    success(res, privateUser(user));
  });
  router.patch('/me', requireAuth, async (req, res) => {
    const { preferences, ...profile } = profileInput.parse(req.body);
    const updates = { ...profile };
    for (const [key, value] of Object.entries(preferences || {}))
      updates['preferences.' + key] = value;
    const user = await User.findByIdAndUpdate(
      req.userId,
      { $set: updates },
      { new: true, runValidators: true },
    ).select('+email +phone +isAdmin');
    success(res, privateUser(user));
  });
  router.delete('/me', requireAuth, async (req, res) => {
    await transact(async (session) => {
      await User.updateOne(
        { _id: req.userId },
        { deletedAt: new Date(), $unset: { email: 1, phone: 1 } },
        { session },
      );
      await RefreshSession.deleteMany({ userId: req.userId }, { session });
    });
    clearSession(res);
    success(res);
  });
  router.get('/search', async (req, res) => {
    const { q, skip, limit } = z.object({ q: text(80, 1), ...paging }).parse(req.query);
    const search = new RegExp(regexLiteral(q.replace(/^@/, '')), 'i');
    const users = await User.find({
      deletedAt: null,
      $or: [{ name: search }, { username: search }, { city: search }],
    })
      .select(publicFields)
      .sort({ name: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean();
    success(res, users);
  });
  router.get(['/profile/:id', '/:id'], async (req, res) => {
    const identifier = text(28, 1).parse(req.params.id);
    const lookup = id.safeParse(identifier);
    const byId =
      lookup.success &&
      (await User.findOne({ _id: lookup.data, deletedAt: null }).select(publicFields).lean());
    const user =
      byId ||
      (await User.findOne({ username: identifier.toLowerCase(), deletedAt: null })
        .select(publicFields)
        .lean());
    if (!user) notFound('We couldn’t find that player.');
    const following = Boolean(
      req.userId && (await Follow.exists({ followerId: req.userId, followingId: user._id })),
    );
    success(res, { ...publicUser(user), following });
  });
  router.get('/:id/:list', async (req, res) => {
    const userId = id.parse(req.params.id);
    const direction = z.enum(['followers', 'following']).parse(req.params.list);
    const { skip, limit } = z.object(paging).parse(req.query);
    const [field, relation] =
      direction === 'followers' ? ['followingId', 'followerId'] : ['followerId', 'followingId'];
    const entries = await Follow.find({ [field]: userId })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate(relation, publicFields, undefined, { match: { deletedAt: null } })
      .lean();
    success(res, entries.map((entry) => entry[relation]).filter(Boolean));
  });
  router.post('/:id/follow', requireAuth, (req, res) => follow(req, res, true));
  router.delete('/:id/follow', requireAuth, (req, res) => follow(req, res, false));
  return router;
}

async function follow(req, res, adding) {
  const followingId = id.parse(req.params.id);
  if (owned(followingId, req.userId))
    throw new HttpError(422, 'You already have a front-row seat to your own game.');
  const filter = { followingId, followerId: req.userId };
  let changed = false;
  try {
    changed = await transact(async (session) => {
      if (!(await User.exists({ _id: followingId, deletedAt: null }).session(session)))
        notFound('We couldn’t find that player.');
      const delta = adding ? 1 : -1;
      const result = adding
        ? await Follow.updateOne(filter, { $setOnInsert: filter }, { upsert: true, session })
        : await Follow.deleteOne(filter, { session });
      if (!(result.upsertedCount || result.deletedCount)) return false;
      await User.updateOne({ _id: req.userId }, { $inc: { followingCount: delta } }, { session });
      await User.updateOne({ _id: followingId }, { $inc: { followersCount: delta } }, { session });
      return true;
    });
  } catch (error) {
    if (!adding || error.code !== 11000) throw error;
  }
  if (adding && changed) await req.app.locals.notify?.(followingId, req.userId, 'follow');
  const player = await User.findById(followingId).select('followersCount').lean();
  success(res, { following: adding, followersCount: player?.followersCount ?? 0 });
}
