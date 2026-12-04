import { Router } from 'express';
import { z } from 'zod';
import { momentCategories } from '@just-play/cricket';
import { requireAuth } from './auth.js';
import {
  forbidden,
  HttpError,
  id,
  imageUrl,
  notFound,
  owned,
  paging,
  success,
  text,
  transact,
  videoUrl,
} from './http.js';
import { canScore, readMatch } from './matches.js';
import { Match, MatchWatch, Team } from './matchModels.js';
import { cloudinary, hasCloud, MAX_MOMENT_DURATION, UploadedMedia } from './media.js';
import { Follow, model, ref, Schema, timestamps, User } from './models.js';
import { publicFields } from './users.js';

const momentSchema = new Schema(
  {
    userId: ref('User', { required: true, index: true }),
    matchId: ref('Match', { index: true }),
    matchVisibility: { type: String, enum: ['public', 'private'], default: 'public', index: true },
    isHidden: { type: Boolean, default: false, index: true },
    cloudinaryPublicId: { type: String, default: '' },
    caption: { type: String, default: '' },
    category: { type: String, enum: momentCategories, default: 'other', index: true },
    videoUrl: { type: String, required: true },
    thumbnailUrl: { type: String, default: '' },
    overNumber: Number,
    ballInOver: Number,
    duration: Number,
    players: { type: [String], default: [] },
    viewsCount: { type: Number, default: 0 },
    likesCount: { type: Number, default: 0 },
    commentsCount: { type: Number, default: 0 },
    savesCount: { type: Number, default: 0 },
  },
  timestamps,
);
momentSchema.index({ createdAt: -1, _id: -1 });
momentSchema.index({ viewsCount: -1, createdAt: -1 });
export const Moment = model('Moment', momentSchema);

const likeSchema = new Schema(
  {
    momentId: ref('Moment', { required: true }),
    userId: ref('User', { required: true }),
  },
  timestamps,
);
likeSchema.index({ momentId: 1, userId: 1 }, { unique: true });
export const MomentLike = model('MomentLike', likeSchema);

const saveSchema = new Schema(
  {
    momentId: ref('Moment', { required: true }),
    userId: ref('User', { required: true }),
  },
  timestamps,
);
saveSchema.index({ momentId: 1, userId: 1 }, { unique: true });
export const MomentSave = model('MomentSave', saveSchema);

const commentSchema = new Schema(
  {
    momentId: ref('Moment', { required: true, index: true }),
    userId: ref('User', { required: true }),
    text: { type: String, required: true },
  },
  timestamps,
);
commentSchema.index({ momentId: 1, createdAt: -1 });
export const MomentComment = model('MomentComment', commentSchema);

const reportSchema = new Schema(
  {
    momentId: ref('Moment', { required: true }),
    userId: ref('User', { required: true }),
    reason: { type: String, required: true },
  },
  timestamps,
);
reportSchema.index({ momentId: 1, userId: 1 }, { unique: true });
export const MomentReport = model('MomentReport', reportSchema);

const viewSchema = new Schema({
  momentId: ref('Moment', { required: true }),
  viewerKey: { type: String, required: true },
  createdAt: { type: Date, default: Date.now, expires: 3600 },
});
viewSchema.index({ momentId: 1, viewerKey: 1 }, { unique: true });
export const MomentView = model('MomentView', viewSchema);

const createInput = z.object({
  caption: text(220).optional(),
  category: z.enum(momentCategories).default('other'),
  videoUrl,
  thumbnailUrl: imageUrl.optional(),
  cloudinaryPublicId: z.string().max(300).optional(),
  matchId: id.optional(),
  overNumber: z.number().int().min(0).max(50).optional(),
  ballInOver: z.number().int().min(1).max(12).optional(),
  duration: z.number().min(0).max(60).optional(),
  players: z.array(text(60, 1)).max(4).optional(),
});

const editInput = z.object({
  caption: text(220).optional(),
  category: z.enum(momentCategories).optional(),
});

const reportReasons = ['spam', 'inappropriate', 'harassment', 'misleading'];

function stripMatchScorers(item) {
  if (!item.matchId || typeof item.matchId !== 'object') return item.matchId;
  const { scorers: _scorers, ...cleanMatch } = item.matchId;
  return cleanMatch;
}

async function decorate(items, userId) {
  if (!userId || !items.length) {
    return items.map((item) => ({
      ...item,
      matchId: stripMatchScorers(item),
      liked: false,
      saved: false,
      following: false,
      canDelete: false,
    }));
  }
  const momentIds = items.map((item) => item._id);
  const authorIds = [
    ...new Set(items.map((item) => item.userId?._id || item.userId).filter(Boolean)),
  ];
  const [likes, saves, follows] = await Promise.all([
    MomentLike.find({ userId, momentId: { $in: momentIds } }).distinct('momentId'),
    MomentSave.find({ userId, momentId: { $in: momentIds } }).distinct('momentId'),
    Follow.find({ followerId: userId, followingId: { $in: authorIds } }).distinct('followingId'),
  ]);
  const likedIds = new Set(likes.map(String));
  const savedIds = new Set(saves.map(String));
  const followedIds = new Set(follows.map(String));
  return items.map((item) => {
    const matchScorers = item.matchId?.scorers || [];
    const canDelete = Boolean(
      owned(item.userId?._id || item.userId, userId) ||
      matchScorers.some((scorer) => owned(scorer, userId)),
    );
    return {
      ...item,
      matchId: stripMatchScorers(item),
      liked: likedIds.has(String(item._id)),
      saved: savedIds.has(String(item._id)),
      following: followedIds.has(String(item.userId?._id || item.userId)),
      canDelete,
    };
  });
}

function parseCursor(raw) {
  if (!raw) return null;
  const [iso, oid] = raw.split('|');
  if (!iso || !oid || !id.safeParse(oid).success) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return { date, oid };
}

export function momentsRouter({ limiters } = {}) {
  const router = Router();
  const noop = (_req, _res, next) => next();
  const l = limiters || {};
  async function handleFeed(req, res) {
    const { matchId, token, userId, tab, category, saved, cursor, limit } = z
      .object({
        matchId: id.optional(),
        token: z.string().max(64).optional(),
        userId: id.optional(),
        tab: z.enum(['for-you', 'following', 'near']).optional(),
        category: z.enum(momentCategories).optional(),
        saved: z.enum(['true']).optional(),
        cursor: z.string().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(50).default(20),
      })
      .parse(req.query);
    if (matchId) await readMatch(matchId, { userId: req.userId, token });
    if (saved === 'true' && !req.userId)
      return success(res, { items: [], hasMore: false, nextCursor: null });
    if (tab === 'following' && !req.userId)
      return success(res, { items: [], hasMore: false, nextCursor: null });

    const conditions = [{ isHidden: { $ne: true } }];
    if (!matchId) {
      if (req.userId) {
        const scoredIds = await Match.find({ scorers: req.userId }).distinct('_id');
        conditions.push({
          $or: [
            { matchVisibility: { $ne: 'private' } },
            ...(scoredIds.length ? [{ matchId: { $in: scoredIds } }] : []),
          ],
        });
      } else {
        conditions.push({ matchVisibility: { $ne: 'private' } });
      }
    }
    if (matchId) conditions.push({ matchId });
    if (userId) conditions.push({ userId });
    if (category) conditions.push({ category });
    if (saved === 'true') {
      const savedIds = await MomentSave.find({ userId: req.userId }).distinct('momentId');
      conditions.push({ _id: { $in: savedIds } });
    }
    if (req.userId) {
      const reportedIds = await MomentReport.find({ userId: req.userId }).distinct('momentId');
      if (reportedIds.length) {
        conditions.push({ _id: { $nin: reportedIds } });
      }
    }
    if (tab === 'following' && req.userId) {
      const [followedUsers, followedMatches, myTeams] = await Promise.all([
        Follow.find({ followerId: req.userId }).distinct('followingId'),
        MatchWatch.find({ userId: req.userId }).distinct('matchId'),
        Team.find({ $or: [{ createdBy: req.userId }, { 'players.userId': req.userId }] }).distinct(
          '_id',
        ),
      ]);
      const teamMatches = myTeams.length
        ? await Match.find({
            $or: [{ teamA: { $in: myTeams } }, { teamB: { $in: myTeams } }],
          }).distinct('_id')
        : [];
      const matchSet = [...new Set([...followedMatches, ...teamMatches])];
      conditions.push({
        $or: [
          { userId: { $in: followedUsers } },
          ...(matchSet.length ? [{ matchId: { $in: matchSet } }] : []),
        ],
      });
    } else if (tab === 'near') {
      const myCity = req.userId
        ? (await User.findById(req.userId).select('city').lean())?.city
        : '';
      if (!myCity) return success(res, { items: [], hasMore: false, nextCursor: null });
      const cityPattern = new RegExp(
        '^' + myCity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$',
        'i',
      );
      const [cityUsers, cityMatches] = await Promise.all([
        User.find({ city: cityPattern, deletedAt: null }).distinct('_id'),
        Match.find({ city: cityPattern }).distinct('_id'),
      ]);
      conditions.push({ $or: [{ userId: { $in: cityUsers } }, { matchId: { $in: cityMatches } }] });
    }

    const parsedCursor = parseCursor(cursor);
    if (parsedCursor) {
      conditions.push({
        $or: [
          { createdAt: { $lt: parsedCursor.date } },
          { createdAt: parsedCursor.date, _id: { $lt: parsedCursor.oid } },
        ],
      });
    }

    const rows = await Moment.find(conditions.length === 1 ? conditions[0] : { $and: conditions })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .populate('userId', publicFields)
      .populate({
        path: 'matchId',
        select: 'title teamA teamB venue city scorers',
        populate: [{ path: 'teamA teamB', select: 'name shortName' }],
      })
      .lean();
    const slice = rows.slice(0, limit);
    const hasMore = rows.length > limit;
    const last = slice.at(-1);
    const nextCursor =
      hasMore && last ? `${new Date(last.createdAt).toISOString()}|${last._id}` : null;
    const items = await decorate(slice, req.userId);
    success(res, { items, hasMore, nextCursor });
  }

  router.get('/', handleFeed);

  router.get('/:id', async (req, res) => {
    const moment = await Moment.findById(id.parse(req.params.id))
      .populate('userId', publicFields)
      .populate({
        path: 'matchId',
        select: 'title teamA teamB scorers',
        populate: [{ path: 'teamA teamB', select: 'name shortName' }],
      })
      .lean();
    if (!moment || moment.isHidden) notFound('We couldn’t find that Moment.');
    if (moment.matchId) {
      await readMatch(String(moment.matchId._id || moment.matchId), {
        userId: req.userId,
        token: z.string().max(64).optional().parse(req.query.token),
      });
    }
    const [decorated] = await decorate([moment], req.userId);
    success(res, decorated);
  });

  router.post('/', l.createMoment || noop, requireAuth, async (req, res) => {
    const input = createInput.parse(req.body);
    let verifiedDuration = input.duration;
    const mediaRecord = await UploadedMedia.findOne({ url: input.videoUrl })
      .select('duration publicId')
      .lean();
    if (typeof mediaRecord?.duration === 'number') {
      if (mediaRecord.duration > MAX_MOMENT_DURATION) {
        throw new HttpError(422, 'Moments must be 60 seconds or shorter.', 'VIDEO_TOO_LONG');
      }
      verifiedDuration = Math.min(MAX_MOMENT_DURATION, Number(mediaRecord.duration.toFixed(2)));
    } else if (hasCloud && (input.cloudinaryPublicId || mediaRecord?.publicId)) {
      const pid = input.cloudinaryPublicId || mediaRecord?.publicId;
      try {
        const asset = await cloudinary.api.resource(pid, { resource_type: 'video' });
        if (typeof asset?.duration === 'number') {
          if (asset.duration > MAX_MOMENT_DURATION) {
            throw new HttpError(422, 'Moments must be 60 seconds or shorter.', 'VIDEO_TOO_LONG');
          }
          verifiedDuration = Math.min(MAX_MOMENT_DURATION, Number(asset.duration.toFixed(2)));
        }
      } catch (err) {
        if (err instanceof HttpError) throw err;
      }
    }
    let matchVisibility = 'public';
    if (input.matchId) {
      const match = await readMatch(input.matchId, { userId: req.userId });
      matchVisibility = match.visibility || 'public';
    }
    const created = await Moment.create({
      ...input,
      duration: verifiedDuration,
      matchVisibility,
      userId: req.userId,
    });
    const populated = await Moment.findById(created._id).populate('userId', publicFields).lean();
    success(
      res,
      { ...populated, liked: false, saved: false, following: false, canDelete: true },
      201,
    );
  });

  router.patch('/:id', requireAuth, async (req, res) => {
    const momentId = id.parse(req.params.id);
    const updates = editInput.parse(req.body);
    const moment = await Moment.findById(momentId).select('userId').lean();
    if (!moment) notFound('We couldn’t find that Moment.');
    if (!owned(moment.userId, req.userId)) forbidden('Only the creator can edit this Moment.');
    const updated = await Moment.findByIdAndUpdate(momentId, { $set: updates }, { new: true })
      .populate('userId', publicFields)
      .populate({
        path: 'matchId',
        select: 'title teamA teamB',
        populate: [{ path: 'teamA teamB', select: 'name shortName' }],
      })
      .lean();
    const [decorated] = await decorate([updated], req.userId);
    success(res, decorated);
  });

  router.post('/:id/view', l.momentView || noop, async (req, res) => {
    const momentId = id.parse(req.params.id);
    const moment = await Moment.findById(momentId).select('viewsCount isHidden').lean();
    if (!moment || moment.isHidden) notFound('We couldn’t find that Moment.');
    const viewerKey = req.userId ? 'u:' + req.userId : 'ip:' + req.ip;
    let viewsCount = moment.viewsCount;
    try {
      const resView = await MomentView.updateOne(
        { momentId, viewerKey },
        { $setOnInsert: { momentId, viewerKey } },
        { upsert: true },
      );
      if (resView.upsertedCount) {
        const updated = await Moment.findByIdAndUpdate(
          momentId,
          { $inc: { viewsCount: 1 } },
          { new: true },
        )
          .select('viewsCount')
          .lean();
        if (updated) viewsCount = updated.viewsCount;
      }
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    success(res, { viewsCount });
  });

  router.post('/:id/like', l.like || noop, requireAuth, (req, res) =>
    toggleReaction(req, res, true, 'like'),
  );
  router.delete('/:id/like', l.like || noop, requireAuth, (req, res) =>
    toggleReaction(req, res, false, 'like'),
  );

  router.post('/:id/save', requireAuth, (req, res) => toggleReaction(req, res, true, 'save'));
  router.delete('/:id/save', requireAuth, (req, res) => toggleReaction(req, res, false, 'save'));

  router.get('/:id/comments', async (req, res) => {
    const momentId = id.parse(req.params.id);
    const { skip, limit } = z.object(paging).parse(req.query);
    const moment = await Moment.findById(momentId).select('matchId').lean();
    if (!moment) notFound('We couldn’t find that Moment.');
    if (moment.matchId) {
      await readMatch(moment.matchId, {
        userId: req.userId,
        token: z.string().max(64).optional().parse(req.query.token),
      });
    }
    const rows = await MomentComment.find({ momentId })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit + 1)
      .populate('userId', publicFields)
      .lean();
    success(res, { items: rows.slice(0, limit), hasMore: rows.length > limit });
  });

  router.post('/:id/comments', l.comment || noop, requireAuth, async (req, res) => {
    const momentId = id.parse(req.params.id);
    const body = z.object({ text: text(240, 1) }).parse(req.body);
    let ownerId = null;
    const comment = await transact(async (session) => {
      const moment = await Moment.findById(momentId)
        .select('userId matchId')
        .session(session)
        .lean();
      if (!moment) notFound('We couldn’t find that Moment.');
      if (moment.matchId) await readMatch(String(moment.matchId), { userId: req.userId, session });
      ownerId = moment.userId;
      const [created] = await MomentComment.create(
        [{ momentId, userId: req.userId, text: body.text }],
        { session },
      );
      await Moment.updateOne({ _id: momentId }, { $inc: { commentsCount: 1 } }, { session });
      return created;
    });
    if (ownerId && !owned(ownerId, req.userId)) {
      await req.app.locals.notify?.(ownerId, req.userId, 'comment', { momentId });
    }
    const populated = await MomentComment.findById(comment._id)
      .populate('userId', publicFields)
      .lean();
    const updated = await Moment.findById(momentId).select('commentsCount').lean();
    success(res, { comment: populated, commentsCount: updated?.commentsCount ?? 0 }, 201);
  });

  router.delete('/:id/comments/:commentId', requireAuth, async (req, res) => {
    const momentId = id.parse(req.params.id);
    const commentId = id.parse(req.params.commentId);
    await transact(async (session) => {
      const [moment, comment] = await Promise.all([
        Moment.findById(momentId).select('userId').session(session).lean(),
        MomentComment.findOne({ _id: commentId, momentId }).session(session).lean(),
      ]);
      if (!moment || !comment) notFound('We couldn’t find that comment.');
      if (!owned(comment.userId, req.userId) && !owned(moment.userId, req.userId)) {
        forbidden('You can only delete your own comments.');
      }
      await MomentComment.deleteOne({ _id: commentId }, { session });
      await Moment.updateOne(
        { _id: momentId, commentsCount: { $gt: 0 } },
        { $inc: { commentsCount: -1 } },
        { session },
      );
    });
    const updated = await Moment.findById(momentId).select('commentsCount').lean();
    success(res, { commentsCount: updated?.commentsCount ?? 0 });
  });

  router.post('/:id/report', l.requests || noop, requireAuth, async (req, res) => {
    const momentId = id.parse(req.params.id);
    const { reason } = z.object({ reason: z.enum(reportReasons) }).parse(req.body);
    if (!(await Moment.exists({ _id: momentId }))) notFound('We couldn’t find that Moment.');
    await MomentReport.updateOne(
      { momentId, userId: req.userId },
      { $set: { reason } },
      { upsert: true },
    );
    const totalReports = await MomentReport.countDocuments({ momentId });
    if (totalReports >= 3) {
      await Moment.updateOne({ _id: momentId }, { $set: { isHidden: true } });
    }
    success(res, { reported: true, hidden: totalReports >= 3 });
  });

  router.delete('/:id', requireAuth, async (req, res) => {
    const momentId = id.parse(req.params.id);
    const moment = await Moment.findById(momentId)
      .select('userId matchId cloudinaryPublicId videoUrl')
      .lean();
    if (!moment) notFound('We couldn’t find that Moment.');
    let scorerAllowed = false;
    if (!owned(moment.userId, req.userId) && moment.matchId) {
      const match = await Match.findById(moment.matchId).select('scorers').lean();
      scorerAllowed = Boolean(match && canScore(match, req.userId));
    }
    if (!owned(moment.userId, req.userId) && !scorerAllowed)
      forbidden('Only the creator or match scorer can delete this Moment.');
    await transact(async (session) => {
      await MomentLike.deleteMany({ momentId }, { session });
      await MomentSave.deleteMany({ momentId }, { session });
      await MomentComment.deleteMany({ momentId }, { session });
      await MomentReport.deleteMany({ momentId }, { session });
      await Moment.deleteOne({ _id: momentId }, { session });
    });
    await req.app.locals.deleteMomentMedia?.(moment);
    success(res);
  });
  return router;
}

async function toggleReaction(req, res, adding, kind) {
  const momentId = id.parse(req.params.id);
  const filter = { momentId, userId: req.userId };
  const Model = kind === 'like' ? MomentLike : MomentSave;
  const countField = kind === 'like' ? 'likesCount' : 'savesCount';
  const flagField = kind === 'like' ? 'liked' : 'saved';
  let ownerId = null;
  let changed = false;
  try {
    changed = await transact(async (session) => {
      const moment = await Moment.findById(momentId).select('userId').session(session).lean();
      if (!moment) notFound('We couldn’t find that Moment.');
      ownerId = moment.userId;
      const result = adding
        ? await Model.updateOne(filter, { $setOnInsert: filter }, { upsert: true, session })
        : await Model.deleteOne(filter, { session });
      if (!(result.upsertedCount || result.deletedCount)) return false;
      await Moment.updateOne(
        { _id: momentId },
        { $inc: { [countField]: adding ? 1 : -1 } },
        { session },
      );
      return true;
    });
  } catch (error) {
    if (!adding || error.code !== 11000) throw error;
  }
  if (kind === 'like' && adding && changed && ownerId && !owned(ownerId, req.userId)) {
    await req.app.locals.notify?.(ownerId, req.userId, 'like', { momentId });
  }
  const latest = await Moment.findById(momentId).select(countField).lean();
  if (!latest) throw new HttpError(404, 'We couldn’t find that Moment.', 'NOT_FOUND');
  success(res, { [flagField]: adding, [countField]: latest[countField] });
}
