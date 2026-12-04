import { Server } from 'socket.io';
import { z } from 'zod';
import { isAllowedOrigin } from './config.js';
import { sessionFromToken } from './auth.js';
import { id } from './http.js';
import { readMatch } from './matches.js';
import { User } from './models.js';

const joinInput = z.object({ matchId: id, token: z.string().max(64).optional() });
const matchRoom = (id) => 'match:' + id;
const userRoom = (id) => 'user:' + id;

export function attachRealtime(server, app) {
  const io = new Server(server, {
    cors: {
      origin: (origin, callback) => callback(null, !origin || isAllowedOrigin(origin)),
      credentials: true,
    },
    allowRequest: (req, callback) =>
      callback(null, !req.headers.origin || isAllowedOrigin(req.headers.origin)),
  });
  io.use(async (socket, next) => {
    try {
      const access = socket.request.headers.cookie?.match(/(?:^|;\s*)jp_access=([^;]+)/)?.[1];
      const userId = sessionFromToken(access);
      if (userId && (await User.exists({ _id: userId, deletedAt: null })))
        socket.data.userId = userId;
      next();
    } catch (error) {
      next(error);
    }
  });
  io.on('connection', (socket) => {
    if (socket.data.userId) socket.join(userRoom(socket.data.userId));
    socket.on('match:join', async (input, reply) => {
      try {
        const { matchId, token } = joinInput.parse(input);
        await readMatch(matchId, { userId: socket.data.userId, token });
        if (socket.data.matchId) socket.leave(matchRoom(socket.data.matchId));
        socket.data.matchId = matchId;
        await socket.join(matchRoom(matchId));
        if (typeof reply === 'function') reply({ success: true });
      } catch {
        if (typeof reply === 'function')
          reply({ success: false, error: 'The match isn’t available with this link.' });
      }
    });
    socket.on('match:leave', () => {
      if (socket.data.matchId) socket.leave(matchRoom(socket.data.matchId));
      socket.data.matchId = null;
    });
  });

  app.locals.broadcast = {
    match(matchId, { game, revision, delivery, before }) {
      const room = io.to(matchRoom(matchId));
      const payload = { matchId, revision, state: game, updatedAt: new Date().toISOString() };
      if (delivery) room.emit('match:ball', { matchId, revision, delivery });
      room.emit('match:update', payload);
      if (
        !['completed', 'abandoned'].includes(before) &&
        ['completed', 'abandoned'].includes(game.status)
      )
        room.emit('match:end', payload);
    },
    notify(userId, notification) {
      io.to(userRoom(userId)).emit('notification:new', notification);
    },
  };
  return io;
}
