import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, requireAuth } from '../middleware/auth.middleware.js';
import {
  Moment,
  MomentComment,
  MomentLike,
  MomentReport,
  MomentSave,
} from '../models/moment.model.js';
import { notFound, success } from '../utils/httpError.js';
import { id, paging, transact } from '../utils/validators.js';
import { publicFields } from './users.routes.js';

export function adminRouter() {
  const router = Router();
  router.use(requireAuth, requireAdmin);

  router.get('/reports', async (req, res) => {
    const { skip, limit } = await import('zod').then(({ z }) => z.object(paging).parse(req.query));
    const grouped = await MomentReport.aggregate([
      {
        $group: {
          _id: '$momentId',
          reportCount: { $sum: 1 },
          reasons: { $addToSet: '$reason' },
          lastReportedAt: { $max: '$createdAt' },
        },
      },
      { $sort: { reportCount: -1, lastReportedAt: -1 } },
      { $skip: skip },
      { $limit: limit },
    ]);

    const momentIds = grouped.map((g) => g._id);
    const moments = await Moment.find({ _id: { $in: momentIds } })
      .populate('userId', publicFields)
      .lean();
    const byId = new Map(moments.map((m) => [String(m._id), m]));

    success(
      res,
      grouped
        .map((row) => ({
          moment: byId.get(String(row._id)) || null,
          reportCount: row.reportCount,
          reasons: row.reasons,
          lastReportedAt: row.lastReportedAt,
        }))
        .filter((item) => item.moment),
    );
  });

  router.delete('/moments/:id', async (req, res) => {
    const momentId = id.parse(req.params.id);
    const deleted = await transact(async (session) => {
      const moment = await Moment.findById(momentId)
        .select('cloudinaryPublicId videoUrl')
        .session(session)
        .lean();
      if (!moment) notFound('We couldn’t find that Moment.');
      await Promise.all([
        MomentLike.deleteMany({ momentId }, { session }),
        MomentSave.deleteMany({ momentId }, { session }),
        MomentComment.deleteMany({ momentId }, { session }),
        MomentReport.deleteMany({ momentId }, { session }),
        Moment.deleteOne({ _id: momentId }, { session }),
      ]);
      return moment;
    });
    await req.app.locals.deleteMomentMedia?.(deleted);
    success(res);
  });

  router.post('/moments/:id/hide', async (req, res) => {
    const momentId = id.parse(req.params.id);
    const { hidden } = z.object({ hidden: z.boolean().default(true) }).parse(req.body);
    const moment = await Moment.findByIdAndUpdate(
      momentId,
      { $set: { isHidden: hidden } },
      { new: true },
    )
      .select('_id isHidden')
      .lean();
    if (!moment) notFound('We couldn’t find that Moment.');
    success(res, moment);
  });

  router.post('/moments/:id/dismiss', async (req, res) => {
    const momentId = id.parse(req.params.id);
    const moment = await transact(async (session) => {
      const updated = await Moment.findByIdAndUpdate(
        momentId,
        { $set: { isHidden: false } },
        { new: true, session },
      )
        .select('_id isHidden')
        .lean();
      if (!updated) notFound('We couldn’t find that Moment.');
      await MomentReport.deleteMany({ momentId }, { session });
      return updated;
    });
    success(res, moment);
  });

  router.delete('/comments/:id', async (req, res) => {
    const commentId = id.parse(req.params.id);
    await transact(async (session) => {
      const comment = await MomentComment.findById(commentId).session(session).lean();
      if (!comment) notFound('We couldn’t find that comment.');
      await MomentComment.deleteOne({ _id: commentId }, { session });
      await Moment.updateOne(
        { _id: comment.momentId, commentsCount: { $gt: 0 } },
        { $inc: { commentsCount: -1 } },
        { session },
      );
    });
    success(res);
  });

  return router;
}
