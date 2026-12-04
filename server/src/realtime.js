import { Server } from 'socket.io';
import { z } from 'zod';
import { isAllowedOrigin } from './config.js';
import { verifyAccessToken } from './auth.js';
import { id } from './http.js';
import { readMatch } from './matches.js';
import { User } from './models.js';

const joinInput = z.object({ matchId: id, token: z.string().max(64).optional() });
const matchRoom = (id) => 'match:' + id;
const userRoom = (id) => 'user:' + id;

async function revalidateSocket(socket) {
  if (!socket.data.userId) return true;
  if (socket.data.tokenExp && Date.now() / 1000 >= socket.data.tokenExp) {
    return false;
  }
  const user = await User.findOne({ _id: socket.data.userId, deletedAt: null })
    .select('tokenVersion')
    .lean();
  if (!user || (user.tokenVersion ?? 0) !== (socket.data.tokenVersion ?? 0)) {
    return false;
  }
  return true;
}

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
      const payload = verifyAccessToken(access);
      if (payload?.sub) {
        const user = await User.findOne({ _id: payload.sub, deletedAt: null })
          .select('tokenVersion')
          .lean();
        if (user && (user.tokenVersion ?? 0) === (payload.tv ?? 0)) {
          socket.data.userId = payload.sub;
          socket.data.tokenVersion = payload.tv ?? 0;
          socket.data.tokenExp = payload.exp || 0;
        }
      }
      next();
    } catch (error) {
      next(error);
    }
  });

  io.on('connection', (socket) => {
    if (socket.data.userId) socket.join(userRoom(socket.data.userId));
    const joinTimes = [];

    const checkInterval = socket.data.userId
      ? setInterval(() => {
          revalidateSocket(socket)
            .then((valid) => {
              if (!valid) {
                socket.emit('auth:expired');
                socket.disconnect(true);
              }
            })
            .catch(() => {});
        }, 60 * 1000)
      : null;

    socket.on('match:join', async (input, reply) => {
      try {
        const now = Date.now();
        while (joinTimes.length && now - joinTimes[0] > 10000) joinTimes.shift();
        if (joinTimes.length >= 15) {
          if (typeof reply === 'function')
            reply({ success: false, error: 'Too many room switches. Wait a moment.' });
          return;
        }
        joinTimes.push(now);

        if (!(await revalidateSocket(socket))) {
          socket.emit('auth:expired');
          socket.disconnect(true);
          return;
        }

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

    socket.on('disconnect', () => {
      if (checkInterval) clearInterval(checkInterval);
    });
  });

  app.locals.disconnectUser = (userId) => {
    if (userId) io.in(userRoom(String(userId))).disconnectSockets(true);
  };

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
