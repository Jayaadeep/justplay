import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { playerRoles } from '@just-play/cricket';
import { config } from '../config/env.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import {
  EmailVerification,
  Follow,
  PasswordReset,
  RefreshSession,
  User,
} from '../models/user.model.js';
import {
  clearSession,
  createSession,
  loginPassword,
  password,
  privateUser,
  publicUser,
} from './auth.routes.js';
import { HttpError, notFound, success } from '../utils/httpError.js';
import {
  email,
  id,
  imageUrl,
  indexedSearchIds,
  owned,
  paging,
  text,
  transact,
} from '../utils/validators.js';

const digest = (value) => createHash('sha256').update(value).digest('hex');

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

export function usersRouter({ limiters } = {}) {
  const router = Router();
  const noop = (_req, _res, next) => next();
  const l = limiters || {};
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

  router.post('/me/password', requireAuth, async (req, res) => {
    const input = z
      .object({ currentPassword: loginPassword, newPassword: password })
      .parse(req.body);
    const account = await User.findOne({ _id: req.userId, deletedAt: null }).select(
      '+passwordHash +email +phone +isAdmin tokenVersion',
    );
    if (!account || !(await bcrypt.compare(input.currentPassword, account.passwordHash))) {
      throw new HttpError(401, 'Current password is incorrect.', 'BAD_CREDENTIALS');
    }
    const passwordHash = await bcrypt.hash(input.newPassword, 12);
    const updatedUser = await transact(async (session) => {
      await RefreshSession.deleteMany({ userId: account._id }, { session });
      return User.findByIdAndUpdate(
        account._id,
        { $set: { passwordHash }, $inc: { tokenVersion: 1 } },
        { new: true, session },
      ).select('+email +phone +isAdmin tokenVersion');
    });
    req.app.locals.disconnectUser?.(account._id);
    await createSession(res, updatedUser);
    success(res, privateUser(updatedUser));
  });

  router.post('/me/email', l.forgotPassword || noop, requireAuth, async (req, res) => {
    const input = z.object({ email, password: loginPassword }).parse(req.body);
    const account = await User.findOne({ _id: req.userId, deletedAt: null }).select(
      '+passwordHash +email',
    );
    if (!account || !(await bcrypt.compare(input.password, account.passwordHash))) {
      throw new HttpError(401, 'Current password is incorrect.', 'BAD_CREDENTIALS');
    }
    const existing = await User.exists({
      email: input.email,
      _id: { $ne: account._id },
      deletedAt: null,
    });
    if (existing) throw new HttpError(409, 'That email is already in use.', 'DUPLICATE');
    const token = randomBytes(32).toString('base64url');
    await EmailVerification.findOneAndUpdate(
      { userId: account._id },
      {
        email: input.email,
        digest: digest(token),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
      { upsert: true },
    );
    const link = new URL('/verify-email?token=' + token, config.publicOrigin).href;
    await req.app.locals.mailer?.({ email: input.email, link, kind: 'verify-email' });
    success(res, { message: 'Check your inbox to verify this email address.' });
  });

  router.delete('/me', requireAuth, async (req, res) => {
    const { password: currentPassword } = z.object({ password: loginPassword }).parse(req.body);
    const account = await User.findOne({ _id: req.userId, deletedAt: null }).select(
      '+passwordHash tokenVersion',
    );
    if (!account || !(await bcrypt.compare(currentPassword, account.passwordHash))) {
      throw new HttpError(401, 'Current password is incorrect.', 'BAD_CREDENTIALS');
    }

    const mediaToDelete = [];
    const uid = account._id;
    const deletedHandle = 'deleted_' + String(uid).slice(-8) + '_' + randomBytes(3).toString('hex');

    await transact(async (session) => {
      const Moment = mongoose.models.Moment;
      const MomentLike = mongoose.models.MomentLike;
      const MomentSave = mongoose.models.MomentSave;
      const MomentComment = mongoose.models.MomentComment;
      const MomentReport = mongoose.models.MomentReport;
      const Notification = mongoose.models.Notification;
      const MatchWatch = mongoose.models.MatchWatch;
      const MatchRequest = mongoose.models.MatchRequest;
      const GuestDismissal = mongoose.models.GuestDismissal;
      const MatchPlayerStats = mongoose.models.MatchPlayerStats;
      const PlayerStats = mongoose.models.PlayerStats;
      const Match = mongoose.models.Match;

      // Clean follows and counts
      const [followingRows, followerRows] = await Promise.all([
        Follow.find({ followerId: uid }).select('followingId').session(session).lean(),
        Follow.find({ followingId: uid }).select('followerId').session(session).lean(),
      ]);
      if (followingRows.length) {
        await User.updateMany(
          { _id: { $in: followingRows.map((r) => r.followingId) }, followersCount: { $gt: 0 } },
          { $inc: { followersCount: -1 } },
          { session },
        );
      }
      if (followerRows.length) {
        await User.updateMany(
          { _id: { $in: followerRows.map((r) => r.followerId) }, followingCount: { $gt: 0 } },
          { $inc: { followingCount: -1 } },
          { session },
        );
      }
      await Follow.deleteMany({ $or: [{ followerId: uid }, { followingId: uid }] }, { session });

      // Clean watches & decrement match follower counts
      if (MatchWatch && Match) {
        const watches = await MatchWatch.find({ userId: uid })
          .select('matchId')
          .session(session)
          .lean();
        if (watches.length) {
          await Match.updateMany(
            { _id: { $in: watches.map((w) => w.matchId) }, followersCount: { $gt: 0 } },
            { $inc: { followersCount: -1 } },
            { session },
          );
          await MatchWatch.deleteMany({ userId: uid }, { session });
        }
      }

      // Delete own moments and reactions/comments authored elsewhere
      if (Moment) {
        const ownMoments = await Moment.find({ userId: uid })
          .select('_id cloudinaryPublicId videoUrl')
          .session(session)
          .lean();
        const ownIds = ownMoments.map((m) => m._id);
        for (const m of ownMoments) {
          if (m.cloudinaryPublicId || m.videoUrl) mediaToDelete.push(m);
        }
        if (ownIds.length) {
          await Promise.all([
            MomentLike?.deleteMany({ momentId: { $in: ownIds } }, { session }),
            MomentSave?.deleteMany({ momentId: { $in: ownIds } }, { session }),
            MomentComment?.deleteMany({ momentId: { $in: ownIds } }, { session }),
            MomentReport?.deleteMany({ momentId: { $in: ownIds } }, { session }),
            Moment.deleteMany({ _id: { $in: ownIds } }, { session }),
          ]);
        }
        if (MomentLike) {
          const likedIds = await MomentLike.find({ userId: uid })
            .distinct('momentId')
            .session(session);
          if (likedIds.length) {
            await Moment.updateMany(
              { _id: { $in: likedIds }, likesCount: { $gt: 0 } },
              { $inc: { likesCount: -1 } },
              { session },
            );
            await MomentLike.deleteMany({ userId: uid }, { session });
          }
        }
        if (MomentSave) {
          const savedIds = await MomentSave.find({ userId: uid })
            .distinct('momentId')
            .session(session);
          if (savedIds.length) {
            await Moment.updateMany(
              { _id: { $in: savedIds }, savesCount: { $gt: 0 } },
              { $inc: { savesCount: -1 } },
              { session },
            );
            await MomentSave.deleteMany({ userId: uid }, { session });
          }
        }
        if (MomentComment) {
          const commentedCounts = await MomentComment.aggregate([
            { $match: { userId: uid } },
            { $group: { _id: '$momentId', count: { $sum: 1 } } },
          ]).session(session);
          for (const row of commentedCounts) {
            await Moment.updateOne(
              { _id: row._id, commentsCount: { $gte: row.count } },
              { $inc: { commentsCount: -row.count } },
              { session },
            );
          }
          await MomentComment.deleteMany({ userId: uid }, { session });
        }
        await MomentReport?.deleteMany({ userId: uid }, { session });
      }

      await Notification?.deleteMany({ $or: [{ userId: uid }, { actorId: uid }] }, { session });
      await MatchRequest?.deleteMany({ userId: uid }, { session });
      await GuestDismissal?.deleteMany({ userId: uid }, { session });
      await PasswordReset.deleteMany({ userId: uid }, { session });
      await EmailVerification.deleteMany({ userId: uid }, { session });
      await RefreshSession.deleteMany({ userId: uid }, { session });

      // Keep match stats & lineups, detach user identity
      await MatchPlayerStats?.updateMany(
        { userId: uid },
        { $unset: { userId: 1 }, $set: { playerName: 'Deleted player', isGuest: true } },
        { session },
      );
      await PlayerStats?.deleteOne({ userId: uid }, { session });
      if (Match) {
        await Match.updateMany(
          { 'lineup.teamA.userId': uid },
          {
            $unset: { 'lineup.teamA.$[elem].userId': 1 },
            $set: {
              'lineup.teamA.$[elem].name': 'Deleted player',
              'lineup.teamA.$[elem].avatarUrl': '',
            },
          },
          { arrayFilters: [{ 'elem.userId': uid }], session },
        );
        await Match.updateMany(
          { 'lineup.teamB.userId': uid },
          {
            $unset: { 'lineup.teamB.$[elem].userId': 1 },
            $set: {
              'lineup.teamB.$[elem].name': 'Deleted player',
              'lineup.teamB.$[elem].avatarUrl': '',
            },
          },
          { arrayFilters: [{ 'elem.userId': uid }], session },
        );
      }

      await User.updateOne(
        { _id: uid },
        {
          $set: {
            name: 'Deleted player',
            username: deletedHandle,
            bio: '',
            city: '',
            avatarUrl: '',
            followersCount: 0,
            followingCount: 0,
            deletedAt: new Date(),
          },
          $inc: { tokenVersion: 1 },
          $unset: { email: 1, phone: 1 },
        },
        { session },
      );
    });

    req.app.locals.disconnectUser?.(uid);
    if (mediaToDelete.length && req.app.locals.deleteMomentMedia) {
      Promise.allSettled(mediaToDelete.map((m) => req.app.locals.deleteMomentMedia(m))).catch(
        () => {},
      );
    }
    clearSession(res);
    success(res);
  });

  router.get(
    '/search',
    (req, _res, next) => (req.query.q === undefined ? next('route') : next()),
    l.search || noop,
    async (req, res) => {
      const { q, skip, limit } = z.object({ q: text(80, 1), ...paging }).parse(req.query);
      const clean = q.replace(/^@/, '').trim();
      const matchedIds = await indexedSearchIds(User, ['name', 'username', 'city'], clean, {
        deletedAt: null,
      });
      const users = matchedIds.length
        ? await User.find({ _id: { $in: matchedIds }, deletedAt: null })
            .select(publicFields)
            .sort({ name: 1, _id: 1 })
            .skip(skip)
            .limit(limit)
            .lean()
        : [];
      success(res, users);
    },
  );
  router.get('/:id', async (req, res) => {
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
  router.get('/:id/:list', async (req, res, next) => {
    if (!['followers', 'following'].includes(req.params.list)) return next('route');
    const userId = id.parse(req.params.id);
    const direction = req.params.list;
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
  router.post('/:id/follow', l.follow || noop, requireAuth, (req, res) => follow(req, res, true));
  router.delete('/:id/follow', l.follow || noop, requireAuth, (req, res) =>
    follow(req, res, false),
  );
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
  if (adding && changed) {
    const Notification = mongoose.models.Notification;
    const recent = Notification
      ? await Notification.exists({
          userId: followingId,
          actorId: req.userId,
          type: 'follow',
          createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        })
      : false;
    if (!recent) await req.app.locals.notify?.(followingId, req.userId, 'follow');
  }
  const player = await User.findById(followingId).select('followersCount').lean();
  success(res, { following: adding, followersCount: player?.followersCount ?? 0 });
}
