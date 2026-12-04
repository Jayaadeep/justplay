import { Router } from 'express';
import { z } from 'zod';
import {
  dismissalTypes,
  extraTypes,
  gameDefinition,
  projectOperation,
  replayGame,
  RulesError,
  scoringSnapshot,
} from '@just-play/cricket';
import { requireAuth } from './auth.js';
import {
  forbidden,
  HttpError,
  id,
  notFound,
  owned,
  success,
  text,
  transact,
  uuid,
} from './http.js';
import { BallEvent, Match, MatchWatch } from './matchModels.js';
import { User } from './models.js';
import { Notification } from './notifications.js';
import { refreshMatchStats } from './stats.js';
import { canScore, readMatch } from './matches.js';
import { publicFields } from './users.js';

const ballInputs = z.object({
  runsOffBat: z.number().int().min(0).max(6).optional(),
  extraType: z.enum(extraTypes).nullable().optional(),
  extraRuns: z.number().int().min(0).max(7).optional(),
  noBallRunsAs: z.enum(['bye', 'leg-bye']).optional(),
  dismissalType: z.enum(dismissalTypes).nullable().optional(),
  dismissedPlayerId: id.nullable().optional(),
  fielderId: id.nullable().optional(),
  nextBatterId: id.nullable().optional(),
  crossed: z.boolean().optional(),
  note: text(160).optional(),
});

const envelope = z.object({
  clientEventId: uuid,
  deviceId: uuid.optional(),
  inningsNumber: z.number().int().min(0).max(4).optional(),
});
const actionInput = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start') }),
  z.object({
    type: z.literal('open-innings'),
    striker: id,
    nonStriker: id.nullable().optional(),
    bowler: id,
    keeper: id.nullable().optional(),
  }),
  z.object({ type: z.literal('swap-strike') }),
  z.object({ type: z.literal('change-bowler'), playerId: id, midOver: z.boolean().optional() }),
  z.object({ type: z.literal('change-keeper'), playerId: id }),
  z.object({ type: z.literal('next-batter'), playerId: id }),
  z.object({
    type: z.literal('retire'),
    playerId: id,
    nextBatterId: id.nullable().optional(),
    retiredOut: z.boolean().optional(),
  }),
  z.object({ type: z.literal('penalty'), runs: z.number().int().min(1).max(20) }),
  z.object({ type: z.literal('end-innings') }),
  z.object({
    type: z.literal('end-match'),
    resultType: z.enum(['no-result', 'abandoned']),
    reason: text(160, 2),
  }),
  z.object({ type: z.literal('accept-tie') }),
  z.object({ type: z.literal('award'), playerId: id.nullable() }),
]);

const deliveryFields = [
  'overNumber',
  'ballInOver',
  'legal',
  'batterId',
  'nonStrikerId',
  'bowlerId',
  'keeperId',
  'runsOffBat',
  'extraType',
  'extraRuns',
  'noBallRunsAs',
  'isWicket',
  'dismissalType',
  'dismissedPlayerId',
  'fielderId',
  'isFreeHit',
  'commentary',
];
const extractDelivery = (delivery) =>
  Object.fromEntries(deliveryFields.map((key) => [key, delivery[key] ?? null]));

export async function matchHistory(matchId, session) {
  const rows = await BallEvent.find({ matchId })
    .sort({ sequence: 1 })
    .select('clientEventId inningsNumber action')
    .session(session || null)
    .lean();
  return rows.map((row) => ({
    id: row.clientEventId,
    inningsNumber: row.inningsNumber,
    action: row.action,
  }));
}

const GAME_CACHE_MAX = 100;
const gameCache = new Map();

function getCachedGame(key) {
  if (!gameCache.has(key)) return null;
  const cached = gameCache.get(key);
  gameCache.delete(key);
  gameCache.set(key, cached);
  return cached;
}

function setCachedGame(key, value) {
  if (gameCache.has(key)) gameCache.delete(key);
  gameCache.set(key, value);
  if (gameCache.size > GAME_CACHE_MAX) {
    const oldest = gameCache.keys().next().value;
    gameCache.delete(oldest);
  }
}

export function invalidateGameCache(matchId) {
  const prefix = String(matchId) + ':';
  for (const key of gameCache.keys()) {
    if (key.startsWith(prefix)) gameCache.delete(key);
  }
}

export function clearGameCache() {
  gameCache.clear();
}

export async function loadGame(match, session) {
  if (!session && match?._id != null && match.revision != null) {
    const key = `${String(match._id)}:${match.revision}`;
    const hit = getCachedGame(key);
    if (hit) return hit;
    const computed = replayGame(gameDefinition(match), await matchHistory(match._id));
    setCachedGame(key, computed);
    return computed;
  }
  return replayGame(gameDefinition(match), await matchHistory(match._id, session));
}

function ruleError(error) {
  if (error instanceof RulesError) throw new HttpError(409, error.message, 'SCORING_CONFLICT');
  throw error;
}

async function refreshDeliveries(matchId, history, game, session) {
  const deliveries = new Map(
    game.innings
      .flatMap((innings) => innings.deliveries)
      .map((delivery) => [delivery.id, delivery]),
  );
  const updates = history
    .filter((event) => event.action.type === 'ball')
    .map(({ id }) => {
      const delivery = deliveries.get(id);
      return {
        updateOne: {
          filter: { clientEventId: id, matchId },
          update: {
            $set: { active: Boolean(delivery), ...(delivery && extractDelivery(delivery)) },
          },
        },
      };
    });
  if (updates.length) await BallEvent.bulkWrite(updates, { session });
}

export async function writeScoring(matchId, userId, operation) {
  try {
    return await transact(async (session) => {
      const match = await Match.findById(matchId).session(session).lean();
      if (!match) notFound('We couldn’t find that match.');
      if (!canScore(match, userId)) forbidden('Only the assigned scorers can record deliveries.');
      const previous = await BallEvent.findOne({ clientEventId: operation.clientEventId })
        .select('matchId')
        .session(session)
        .lean();
      if (previous && !owned(previous.matchId, matchId))
        throw new HttpError(409, 'That action ID belongs to another match.');
      const history = await matchHistory(matchId, session);
      const current = replayGame(gameDefinition(match), history);
      if (previous) {
        return {
          game: current,
          history,
          revision: match.revision,
          duplicate: true,
          before: match.status,
        };
      }
      if (history.length >= 8000)
        throw new HttpError(409, 'This match has reached the record limit.');
      const projected = projectOperation(current, history, operation);
      const sequence = match.revision + 1;
      const { entry, game, delivery, undone } = projected;
      const snapshot = scoringSnapshot(game);
      const finished = ['completed', 'abandoned'].includes(snapshot.status);
      await Match.updateOne(
        { _id: matchId },
        {
          $set: {
            ...snapshot,
            revision: sequence,
            completedAt: finished ? match.completedAt || new Date() : null,
          },
        },
        { session },
      );
      await BallEvent.create(
        [
          {
            matchId,
            scorerId: userId,
            sequence,
            inningsNumber: entry.inningsNumber,
            clientEventId: entry.id,
            action: entry.action,
            deviceId: operation.deviceId,
            ...(delivery && extractDelivery(delivery)),
          },
        ],
        { session },
      );
      if (['edit', 'undo'].includes(entry.action.type))
        await refreshDeliveries(matchId, history, game, session);
      if (
        (game.status === 'completed' || match.status === 'completed') &&
        entry.action.type !== 'award'
      ) {
        await refreshMatchStats(match, game, session);
      }
      return {
        game,
        history: [...history, entry],
        entry,
        revision: sequence,
        undone,
        delivery,
        duplicate: false,
        before: match.status,
      };
    });
  } catch (error) {
    ruleError(error);
  }
}

export function scoringRouter() {
  const router = Router({ mergeParams: true });
  router.get('/:id/score', requireAuth, async (req, res) => {
    const payload = await transact(async (session) => {
      const match = await readMatch(req.params.id, { userId: req.userId, session });
      if (!canScore(match, req.userId))
        forbidden('Only the assigned scorers can open this score pad.');
      const history = await matchHistory(match._id, session);
      return {
        history,
        game: replayGame(gameDefinition(match), history),
        revision: match.revision,
      };
    });
    success(res, payload);
  });

  router.get('/:id/scorecard', async (req, res) => {
    const token = z.string().max(64).optional().parse(req.query.token);
    const match = await readMatch(req.params.id, { userId: req.userId, token });
    success(res, await loadGame(match));
  });
  router.post('/:id/balls', requireAuth, (req, res) =>
    commit(req, res, { type: 'ball', ...ballInputs.parse(req.body) }, 201),
  );
  router.delete('/:id/balls/last', requireAuth, (req, res) =>
    commit(req, res, { type: 'undo', targetId: uuid.optional().parse(req.body?.targetId) }),
  );
  router.patch('/:id/balls/:ballId', requireAuth, async (req, res) => {
    const matchId = id.parse(req.params.id);
    const ref = z.union([uuid, id]).parse(req.params.ballId);
    let targetId = ref;
    if (id.safeParse(ref).success) {
      const event = await BallEvent.findOne({ _id: ref, matchId, 'action.type': 'ball' })
        .select('clientEventId')
        .lean();
      if (!event) notFound('We couldn’t find that delivery.');
      targetId = event.clientEventId;
    }
    return commit(req, res, {
      type: 'edit',
      targetId,
      ball: { type: 'ball', ...ballInputs.parse(req.body?.ball || req.body) },
    });
  });
  router.post('/:id/end-innings', requireAuth, (req, res) =>
    commit(req, res, { type: 'end-innings' }),
  );
  router.post('/:id/complete', requireAuth, (req, res) => {
    const body = req.body || {};
    const action = actionInput.parse(
      body.action ||
        (body.type
          ? body
          : body.resultType
            ? {
                ...body,
                type: body.resultType === 'tie' ? 'accept-tie' : 'end-match',
              }
            : null),
    );
    if (!['accept-tie', 'end-match', 'award'].includes(action.type))
      throw new HttpError(422, 'Choose a valid match result.');
    return commit(req, res, action);
  });
  router.post('/:id/actions', requireAuth, (req, res) =>
    commit(req, res, actionInput.parse(req.body?.action)),
  );
  return router;
}

async function notifyFollowersOnEvent(app, matchId, actorId, result) {
  const { game, delivery, before } = result;
  const link = '/match/' + matchId;
  const pendingEvents = [];

  if (before === 'upcoming' && game.status === 'live') {
    pendingEvents.push({ type: 'match_start', buildMessage: (title) => `${title} is now live` });
  }
  if (delivery?.isWicket) {
    pendingEvents.push({
      type: 'match_wicket',
      buildMessage: (title) => `Wicket! ${delivery.commentary || title}`,
    });
    const inn = game.innings?.at(-1);
    const bowlerWickets = inn?.bowling?.[delivery.bowlerId]?.wickets || 0;
    if (bowlerWickets === 5) {
      pendingEvents.push({
        type: 'match_milestone',
        buildMessage: (title) => `5-wicket haul! ${title}`,
      });
    }
  } else if (delivery) {
    const inn = game.innings?.at(-1);
    const batterRuns = inn?.batting?.[delivery.batterId]?.runs || 0;
    const prevRuns = batterRuns - (delivery.runsOffBat || 0);
    const milestoneLabel =
      prevRuns < 100 && batterRuns >= 100
        ? 'Century!'
        : prevRuns < 50 && batterRuns >= 50
          ? 'Half-century!'
          : '';
    if (milestoneLabel) {
      pendingEvents.push({
        type: 'match_milestone',
        buildMessage: (title) => `${milestoneLabel} ${title}`,
      });
    }
  }
  if (
    !['completed', 'abandoned'].includes(before) &&
    ['completed', 'abandoned'].includes(game.status)
  ) {
    pendingEvents.push({
      type: 'match_finish',
      buildMessage: (title) =>
        game.status === 'abandoned'
          ? `${title} was abandoned`
          : `${title} finished — view final scorecard`,
    });
  }

  if (!pendingEvents.length) return;

  const rawFollowers = await MatchWatch.find({ matchId }).distinct('userId');
  const recipients = rawFollowers.filter((uid) => !owned(uid, actorId));
  if (!recipients.length) return;

  const [match, enabledUsers, actorDoc] = await Promise.all([
    Match.findById(matchId)
      .select('title teamA teamB')
      .populate('teamA teamB', 'shortName name')
      .lean(),
    User.find({
      _id: { $in: recipients },
      deletedAt: null,
      'preferences.notifications': { $ne: false },
    })
      .select('_id')
      .lean(),
    User.findById(actorId).select(publicFields).lean(),
  ]);
  if (!match || !enabledUsers.length) return;

  const title = match.title || `${match.teamA?.shortName} vs ${match.teamB?.shortName}`;
  const docs = [];
  for (const recipient of enabledUsers) {
    for (const event of pendingEvents) {
      docs.push({
        userId: recipient._id,
        actorId,
        type: event.type,
        matchId,
        message: event.buildMessage(title),
        link,
      });
    }
  }
  if (!docs.length) return;

  const inserted = await Notification.insertMany(docs, { ordered: false });
  if (app.locals.broadcast?.notify) {
    for (const doc of inserted) {
      app.locals.broadcast.notify(String(doc.userId), { ...doc.toObject(), actorId: actorDoc });
    }
  }
}

async function commit(req, res, action, code = 200) {
  const matchId = id.parse(req.params.id);
  const input = envelope.parse(req.body);
  const result = await writeScoring(matchId, req.userId, { ...input, action });
  if (!result.duplicate) {
    invalidateGameCache(matchId);
    req.app.locals.broadcast?.match(matchId, result);
    void notifyFollowersOnEvent(req.app, matchId, req.userId, result).catch((err) =>
      console.error('Follower notification failed:', err),
    );
    Promise.resolve(req.app.locals.matchChanged?.(matchId, result, action)).catch((err) =>
      console.error('Match follow-up failed:', err),
    );
  }
  const full = req.query.full === '1';
  const payload = full
    ? result
    : result.duplicate
      ? { revision: result.revision, duplicate: true, before: result.before }
      : {
          revision: result.revision,
          duplicate: false,
          before: result.before,
          entry: result.entry,
          delivery: result.delivery ?? null,
          undone: result.undone ?? null,
          snapshot: scoringSnapshot(result.game),
        };
  success(res, payload, result.duplicate ? 200 : code);
}
