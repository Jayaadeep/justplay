import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { io as connect } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mergeMatchPatch } from '../../client/src/realtime.js';
import { createApp } from '../src/app.js';
import { localReplicaSet } from '../src/db.js';
import { BallEvent, Match, MatchWatch, Team } from '../src/matchModels.js';
import { Follow, PasswordReset, RefreshSession, User } from '../src/models.js';
import { Notification } from '../src/notifications.js';
import { attachRealtime } from '../src/realtime.js';
import { clearGameCache, loadGame } from '../src/scoring.js';
import { MatchPlayerStats, PlayerStats } from '../src/stats.js';
import { Tournament } from '../src/tournaments.js';

let mongo;
let app;
let scorer;
let scorerUser;
let fanOn;
let fanOnUser;
let fanOff;
let fanOffUser;
let teamA;
let teamB;
const base = '/api/v1';

beforeAll(async () => {
  mongo = await localReplicaSet();
  await mongoose.connect(mongo.getUri('perf_test'));
  await Promise.all(
    [
      User,
      RefreshSession,
      PasswordReset,
      Follow,
      Team,
      Tournament,
      Match,
      MatchWatch,
      BallEvent,
      MatchPlayerStats,
      PlayerStats,
      Notification,
    ].map((model) => model.init()),
  );
  app = createApp();
  scorer = request.agent(app);
  fanOn = request.agent(app);
  fanOff = request.agent(app);

  scorerUser = (
    await scorer
      .post(base + '/auth/register')
      .send({ name: 'Perf Scorer', identity: 'perf1@example.com', password: 'Password123!' })
      .expect(201)
  ).body.data;
  fanOnUser = (
    await fanOn
      .post(base + '/auth/register')
      .send({
        name: 'Perf Fan Subscribed',
        identity: 'perf2@example.com',
        password: 'Password123!',
      })
      .expect(201)
  ).body.data;
  fanOffUser = (
    await fanOff
      .post(base + '/auth/register')
      .send({ name: 'Perf Fan Muted', identity: 'perf3@example.com', password: 'Password123!' })
      .expect(201)
  ).body.data;
  await fanOff
    .patch(base + '/users/me')
    .send({ preferences: { notifications: false } })
    .expect(200);

  teamA = (
    await scorer
      .post(base + '/teams')
      .send({ name: 'Velocity XI', shortName: 'VEL', city: 'Pune' })
      .expect(201)
  ).body.data;
  teamB = (
    await scorer
      .post(base + '/teams')
      .send({ name: 'Dynamo United', shortName: 'DYN', city: 'Pune' })
      .expect(201)
  ).body.data;

  await scorer
    .post(`${base}/teams/${teamA._id}/players`)
    .send({ userId: scorerUser._id, role: 'batter' })
    .expect(201);
  await scorer
    .post(`${base}/teams/${teamA._id}/players`)
    .send({ guestName: 'Velocity Partner', role: 'batter' })
    .expect(201);
  await scorer
    .post(`${base}/teams/${teamB._id}/players`)
    .send({ userId: fanOnUser._id, role: 'bowler' })
    .expect(201);
  await scorer
    .post(`${base}/teams/${teamB._id}/players`)
    .send({ guestName: 'Dynamo Keeper', role: 'wicketkeeper' })
    .expect(201);
});

afterAll(async () => {
  clearGameCache();
  await mongoose.disconnect();
  await mongo?.stop();
});

describe('Phase 3 performance optimizations', () => {
  it('returns compact scoring payloads by default, full state with ?full=1, caches loadGame, streams compact socket patches, and batches follower notifications', async () => {
    const tA = (await scorer.get(`${base}/teams/${teamA._id}`).expect(200)).body.data.players;
    const tB = (await scorer.get(`${base}/teams/${teamB._id}`).expect(200)).body.data.players;

    const match = (
      await scorer
        .post(base + '/matches')
        .send({
          teamA: teamA._id,
          teamB: teamB._id,
          visibility: 'public',
          scheduledAt: new Date().toISOString(),
          oversPerInnings: 5,
          playersPerSide: 2,
          venue: 'Deccan Gymkhana',
          ballType: 'leather',
          toss: { wonBy: teamA._id, decision: 'bat' },
          lineup: {
            teamA: [tA[0]._id, tA[1]._id],
            teamB: [tB[0]._id, tB[1]._id],
            opener: tA[0]._id,
            nonStriker: tA[1]._id,
            bowler: tB[0]._id,
            keeper: tB[1]._id,
          },
        })
        .expect(201)
    ).body.data;

    await fanOn.post(`${base}/matches/${match._id}/watch`).expect(200);
    await fanOff.post(`${base}/matches/${match._id}/watch`).expect(200);

    const server = createServer(app);
    const io = attachRealtime(server, app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const socket = connect('http://127.0.0.1:' + server.address().port, {
      transports: ['websocket'],
    });

    try {
      await new Promise((resolve, reject) => {
        socket.once('connect', resolve);
        socket.once('connect_error', reject);
      });

      await scorer
        .post(`${base}/matches/${match._id}/actions`)
        .send({ clientEventId: randomUUID(), action: { type: 'start' } })
        .expect(200);

      // match:join returns initial full state + revision
      const joined = await socket.timeout(3000).emitWithAck('match:join', { matchId: match._id });
      expect(joined.success).toBe(true);
      expect(joined.revision).toBe(1);
      expect(joined.state.status).toBe('live');

      const updatePromise = new Promise((resolve) => socket.once('match:update', resolve));

      // Compact scoring response by default (no full game/history)
      const compactRes = (
        await scorer
          .post(`${base}/matches/${match._id}/balls`)
          .send({ clientEventId: randomUUID(), runsOffBat: 6 })
          .expect(201)
      ).body.data;
      expect(compactRes.game).toBeUndefined();
      expect(compactRes.history).toBeUndefined();
      expect(compactRes.snapshot.innings[0].runs).toBe(6);
      expect(compactRes.entry.action.type).toBe('ball');

      // Socket match:update omits full state wrapper and sends compact summary
      const patch = await updatePromise;
      expect(patch.state).toBeUndefined();
      expect(patch.summary.innings[0].runs).toBe(6);
      expect(patch.delivery.runsOffBat).toBe(6);

      const merged = mergeMatchPatch(joined.state, patch);
      expect(merged.innings[0].runs).toBe(6);
      expect(merged.innings[0].deliveries).toHaveLength(1);

      // ?full=1 returns full game + history
      const fullRes = (
        await scorer
          .post(`${base}/matches/${match._id}/balls?full=1`)
          .send({ clientEventId: randomUUID(), runsOffBat: 4 })
          .expect(201)
      ).body.data;
      expect(fullRes.game.innings[0].runs).toBe(10);
      expect(fullRes.history.length).toBeGreaterThanOrEqual(3);

      // loadGame caches per (matchId, revision) and returns cached instance when unchanged
      clearGameCache();
      const matchDoc = await Match.findById(match._id).lean();
      const firstLoad = await loadGame(matchDoc);
      const secondLoad = await loadGame(matchDoc);
      expect(secondLoad).toBe(firstLoad);

      // Trigger wicket -> background batched notification
      await scorer
        .post(`${base}/matches/${match._id}/balls`)
        .send({ clientEventId: randomUUID(), dismissalType: 'bowled' })
        .expect(201);

      let fanOnNotes = [];
      for (let i = 0; i < 20; i += 1) {
        fanOnNotes = await Notification.find({ userId: fanOnUser._id, matchId: match._id }).lean();
        if (fanOnNotes.some((n) => n.type === 'match_wicket')) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(fanOnNotes.some((n) => n.type === 'match_wicket')).toBe(true);
      expect(
        await Notification.countDocuments({ userId: fanOffUser._id, matchId: match._id }),
      ).toBe(0);
    } finally {
      socket.disconnect();
      await io.close();
    }
  });

  it('paginates leaderboard in MongoDB with accurate me rank and searches across >100 teams', async () => {
    const matchId1 = new mongoose.Types.ObjectId();
    const u1 = await User.create({
      name: 'Leader Alpha',
      username: 'leader_alpha',
      passwordHash: 'hash',
      city: 'Pune',
    });
    const u2 = await User.create({
      name: 'Leader Beta',
      username: 'leader_beta',
      passwordHash: 'hash',
      city: 'Pune',
    });

    await MatchPlayerStats.insertMany([
      {
        matchId: matchId1,
        playerId: String(u1._id),
        userId: u1._id,
        playerName: u1.name,
        isGuest: false,
        isPublic: true,
        countsForStats: true,
        oversPerInnings: 6,
        minRegisteredPerSide: 2,
        runs: 120,
        balls: 60,
        batted: true,
        date: new Date(),
      },
      {
        matchId: matchId1,
        playerId: String(u2._id),
        userId: u2._id,
        playerName: u2.name,
        isGuest: false,
        isPublic: true,
        countsForStats: true,
        oversPerInnings: 6,
        minRegisteredPerSide: 2,
        runs: 80,
        balls: 40,
        batted: true,
        date: new Date(),
      },
      {
        matchId: matchId1,
        playerId: String(scorerUser._id),
        userId: scorerUser._id,
        playerName: scorerUser.name,
        isGuest: false,
        isPublic: true,
        countsForStats: true,
        oversPerInnings: 6,
        minRegisteredPerSide: 2,
        runs: 25,
        balls: 20,
        batted: true,
        date: new Date(),
      },
    ]);

    const page1 = (
      await scorer.get(`${base}/leaderboard?stat=runs&period=all&limit=1&skip=0`).expect(200)
    ).body.data;
    expect(page1.items).toHaveLength(1);
    expect(page1.items[0].rank).toBe(1);
    expect(page1.hasMore).toBe(true);
    // "me" is rank 3 even on page 1 (limit=1)
    expect(page1.me.rank).toBe(3);
    expect(page1.me.value).toBe(25);

    const page2 = (
      await scorer.get(`${base}/leaderboard?stat=runs&period=all&limit=1&skip=1`).expect(200)
    ).body.data;
    expect(page2.items[0].rank).toBe(2);
    expect(page2.items[0].value).toBe(80);

    // Search beyond 100 matching teams
    const bulkTeams = [];
    for (let i = 0; i < 105; i += 1) {
      bulkTeams.push({
        name: `Comet ${String(i).padStart(3, '0')}`,
        shortName: `C${String(i).padStart(3, '0')}`,
        city: 'Pune',
        createdBy: scorerUser._id,
      });
    }
    const insertedTeams = await Team.insertMany(bulkTeams);
    const lastComet = insertedTeams[104];
    await Match.create({
      teamA: lastComet._id,
      teamB: teamB._id,
      scheduledAt: new Date(),
      venue: 'Star Turf',
      city: 'Pune',
      oversPerInnings: 6,
      playersPerSide: 2,
      maxOversPerBowler: 2,
      ballType: 'tennis',
      visibility: 'public',
      createdBy: scorerUser._id,
      scorers: [scorerUser._id],
      status: 'upcoming',
    });

    const foundMatches = (await request(app).get(`${base}/matches?q=Comet&limit=20`).expect(200))
      .body.data;
    expect(foundMatches.some((m) => String(m.teamA._id) === String(lastComet._id))).toBe(true);

    const searchAll = (await request(app).get(`${base}/search?q=Leader`).expect(200)).body.data;
    expect(searchAll.players.length).toBeGreaterThanOrEqual(2);
  });
});
