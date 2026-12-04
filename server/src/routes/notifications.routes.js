import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.middleware.js';
import { Notification } from '../models/notification.model.js';
import { publicFields } from './users.routes.js';
import { success } from '../utils/httpError.js';
import { id, paging } from '../utils/validators.js';

export function notificationsRouter() {
  const router = Router();

  router.get('/', requireAuth, async (req, res) => {
    const { skip, limit } = z.object(paging).parse(req.query);
    const [items, unreadCount] = await Promise.all([
      Notification.find({ userId: req.userId })
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .populate('actorId', publicFields)
        .lean(),
      Notification.countDocuments({ userId: req.userId, read: false }),
    ]);
    success(res, { items, unreadCount });
  });

  router.post('/read', requireAuth, async (req, res) => {
    const body = z.object({ id: id.optional() }).parse(req.body || {});
    const filter = { userId: req.userId, read: false, ...(body.id ? { _id: body.id } : {}) };
    await Notification.updateMany(filter, { $set: { read: true } });
    const unreadCount = await Notification.countDocuments({ userId: req.userId, read: false });
    success(res, { unreadCount });
  });

  return router;
}
