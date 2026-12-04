import { createServer } from 'node:http';
import { io as connect } from 'socket.io-client';
import { attachRealtime } from '../src/realtime/socket.js';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { localReplicaSet } from '../src/config/database.js';

const base = '/api/v1';
let mongo, app, owner, visitor, ownerId, visitorId, teamA, teamB, match;
const pass = 'SaturdayCricket!';
const createTeam = async (name, shortName) => {
  const team = await owner
    .post(base + '/teams')
    .send({ name, shortName, city: 'Bengaluru' })
    .expect(201);
  const path = base + '/teams/' + team.body.data._id + '/players';
  await owner
    .post(path)
    .send({ guestName: name + ' Opener' })
    .expect(201);
  const roster = await owner
    .post(path)
    .send({ guestName: name + ' Captain' })
    .expect(201);
  return roster.body.data;
};
beforeAll(async () => {
  mongo = await localReplicaSet();
  await mongoose.connect(mongo.getUri('cricket_api'));
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  app = createApp();
  owner = request.agent(app);
  visitor = request.agent(app);
  ownerId = (
    await owner
      .post(base + '/auth/register')
      .send({ name: 'Team Owner', email: 'owner@example.com', password: pass })
      .expect(201)
  ).body.data._id;
  visitorId = (
    await visitor
      .post(base + '/auth/register')
      .send({ name: 'Other Scorer', email: 'visitor@example.com', password: pass })
      .expect(201)
  ).body.data._id;
  teamA = await createTeam('Falcons', 'fal');
  teamB = await createTeam('Tigers', 'tig');
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

it('restricts roster edits to the team owner and supports account and guest players', async () => {
  const path = base + '/teams/' + teamA._id;
  await visitor.patch(path).send({ city: 'Chennai' }).expect(403);
  await owner
    .post(path + '/players')
    .send({ userId: ownerId })
    .expect(201);
  await owner
    .post(path + '/players')
    .send({ userId: ownerId })
    .expect(409);
  const roster = await request(app).get(path).expect(200);
  expect(roster.body.data.players[2].userId.name).toBe('Team Owner');
});

it('creates a private match and enforces the sharing token', async () => {
  const game = await owner
    .post(base + '/matches')
    .send({
      teamA: teamA._id,
      teamB: teamB._id,
      visibility: 'private',
      scheduledAt: new Date().toISOString(),
      oversPerInnings: 6,
      playersPerSide: 2,
      venue: 'Club Ground',
      ballType: 'tennis',
    })
    .expect(201);
  match = game.body.data;
  expect(match.maxOversPerBowler).toBe(2);
  await request(app)
    .get(base + '/matches/' + match._id)
    .expect(404);
  await request(app)
    .get(base + '/matches/' + match._id)
    .query({ token: match.shareToken })
    .expect(200);
  expect((await request(app).get(base + '/matches?status=upcoming')).body.data).toHaveLength(0);
});

it('sets the toss and playing sides, and assigns exactly one additional scorer', async () => {
  const path = base + '/matches/' + match._id;
  await owner
    .patch(path + '/toss')
    .send({ wonBy: teamA._id, decision: 'bat' })
    .expect(200);
  const [opener, nonStriker] = teamA.players.map((player) => player._id);
  const [bowler, keeper] = teamB.players.map((player) => player._id);
  const lineup = {
    teamA: [opener, nonStriker],
    teamB: [bowler, keeper],
    opener,
    nonStriker,
    bowler,
    keeper,
  };
  await owner
    .patch(path + '/lineup')
    .send({ ...lineup, bowler: keeper })
    .expect(422);
  await owner
    .patch(path + '/lineup')
    .send(lineup)
    .expect(200);
  await owner
    .patch(path + '/scorers')
    .send({ userId: visitorId })
    .expect(200);
  const response = await visitor.get(path).expect(200);
  expect(response.body.data.canScore).toBe(true);
  expect(response.body.data.scorers).toHaveLength(2);
  expect(response.body.data.lineup.teamA[0].name).toBe('Falcons Opener');
  await visitor
    .patch(path + '/scorers')
    .send({ userId: null })
    .expect(403);
  await owner.delete(base + '/teams/' + teamA._id).expect(409);
});

it('serializes scored deliveries, deduplicates retries, and recomputes edits and undo', async () => {
  const path = base + '/matches/' + match._id;
  await owner
    .post(path + '/actions')
    .send({ clientEventId: randomUUID(), action: { type: 'start' } })
    .expect(200);
  const first = { clientEventId: randomUUID(), runsOffBat: 1, inningsNumber: 1 };
  const duplicate = await Promise.all([
    owner.post(path + '/balls').send(first),
    visitor.post(path + '/balls').send(first),
  ]);
  expect(duplicate.map((result) => result.status).sort()).toEqual([200, 201]);
  const second = { clientEventId: randomUUID(), runsOffBat: 4, inningsNumber: 1 };
  const scored = await visitor
    .post(path + '/balls?full=1')
    .send(second)
    .expect(201);
  const a2 = teamA.players[1]._id;
  expect(scored.body.data.game.innings[0].batting[a2].runs).toBe(4);
  const edited = await owner
    .patch(path + '/balls/' + first.clientEventId + '?full=1')
    .send({ clientEventId: randomUUID(), ball: { runsOffBat: 2 } })
    .expect(200);
  expect(edited.body.data.game.innings[0].batting[teamA.players[0]._id].runs).toBe(6);
  await owner
    .delete(path + '/balls/last')
    .send({ clientEventId: randomUUID(), targetId: first.clientEventId })
    .expect(409);
  const undone = await owner
    .delete(path + '/balls/last')
    .send({ clientEventId: randomUUID(), targetId: second.clientEventId })
    .expect(200);
  expect(undone.body.data.undone.runsOffBat).toBe(4);
  expect(undone.body.data.game).toBeUndefined();
  expect(undone.body.data.snapshot.innings[0]).toMatchObject({ runs: 2, legalBalls: 1 });
  const card = await request(app)
    .get(path + '/scorecard')
    .query({ token: match.shareToken })
    .expect(200);
  expect(card.body.data.innings[0].runs).toBe(2);
  await request(app)
    .post(path + '/balls')
    .send(second)
    .expect(401);
  await owner
    .patch(path + '/lineup')
    .send({})
    .expect(409);
});

it('streams new deliveries only to viewers who join the private match correctly', async () => {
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
    const denied = await socket.timeout(3000).emitWithAck('match:join', { matchId: match._id });
    expect(denied.success).toBe(false);
    const joined = await socket
      .timeout(3000)
      .emitWithAck('match:join', { matchId: match._id, token: match.shareToken });
    expect(joined.success).toBe(true);
    const records = new Promise((resolve) => socket.once('match:ball', resolve));
    await owner
      .post(base + '/matches/' + match._id + '/balls')
      .send({ clientEventId: randomUUID(), runsOffBat: 0 })
      .expect(201);
    expect(await records).toMatchObject({
      matchId: match._id,
      delivery: { runsOffBat: 0, legal: true },
    });
  } finally {
    socket.disconnect();
    await io.close();
  }
});

it('guards actions by innings and persists no-result outcomes', async () => {
  const path = base + '/matches/' + match._id;
  await owner
    .post(path + '/balls')
    .send({ clientEventId: randomUUID(), runsOffBat: 1, inningsNumber: 2 })
    .expect(409);
  const matchEnd = await owner
    .post(path + '/complete')
    .send({ clientEventId: randomUUID(), resultType: 'no-result', reason: 'Rain' })
    .expect(200);
  expect(matchEnd.body.data.snapshot).toMatchObject({
    status: 'completed',
    result: { type: 'no-result', reason: 'Rain' },
  });
});

it('recomputes public player totals, standings and tournament leaderboard after a completed match is edited', async () => {
  const tournament = (
    await owner
      .post(base + '/tournaments')
      .send({
        name: 'Club league',
        format: 'league',
        teams: [teamA._id, teamB._id],
      })
      .expect(201)
  ).body.data;
  const a = (
    await request(app)
      .get(base + '/teams/' + teamA._id)
      .expect(200)
  ).body.data.players;
  const lineup = {
    teamA: [a[2]._id, a[0]._id],
    teamB: teamB.players.map((player) => player._id),
    opener: a[2]._id,
    nonStriker: a[0]._id,
    bowler: teamB.players[0]._id,
    keeper: teamB.players[1]._id,
  };
  const created = (
    await owner
      .post(base + '/matches')
      .send({
        teamA: teamA._id,
        teamB: teamB._id,
        visibility: 'public',
        scheduledAt: new Date().toISOString(),
        oversPerInnings: 1,
        playersPerSide: 2,
        venue: 'Club Ground',
        ballType: 'tennis',
        lineup,
        toss: { wonBy: teamA._id, decision: 'bat' },
        tournamentId: tournament._id,
      })
      .expect(201)
  ).body.data;
  const path = base + '/matches/' + created._id;
  await owner
    .post(path + '/actions')
    .send({ clientEventId: randomUUID(), action: { type: 'start' } })
    .expect(200);
  const ball = randomUUID();
  await owner
    .post(path + '/balls')
    .send({ clientEventId: ball, runsOffBat: 4 })
    .expect(201);
  await owner
    .post(path + '/end-innings')
    .send({ clientEventId: randomUUID() })
    .expect(200);
  await owner
    .post(path + '/actions')
    .send({
      clientEventId: randomUUID(),
      action: {
        type: 'open-innings',
        striker: lineup.bowler,
        nonStriker: lineup.keeper,
        bowler: lineup.opener,
        keeper: lineup.nonStriker,
      },
    })
    .expect(200);
  await owner
    .post(path + '/balls')
    .send({ clientEventId: randomUUID(), runsOffBat: 1 })
    .expect(201);
  const result = await owner
    .post(path + '/end-innings')
    .send({ clientEventId: randomUUID() })
    .expect(200);
  expect(result.body.data.snapshot.result).toMatchObject({
    type: 'runs',
    margin: 3,
    winner: teamA._id,
  });
  const original = await request(app)
    .get(base + '/stats/players/' + ownerId)
    .expect(200);
  expect(original.body.data.batting).toMatchObject({ runs: 4, innings: 1, fours: 1, sixes: 0 });
  await owner
    .patch(path + '/balls/' + ball)
    .send({ clientEventId: randomUUID(), ball: { runsOffBat: 6 } })
    .expect(200);
  const refreshed = await request(app)
    .get(base + '/stats/players/' + ownerId)
    .expect(200);
  expect(refreshed.body.data.batting).toMatchObject({ runs: 6, innings: 1, fours: 0, sixes: 1 });
  const standings = await request(app)
    .get(base + '/tournaments/' + tournament._id + '/table')
    .expect(200);
  expect(standings.body.data[0]).toMatchObject({ wins: 1, points: 2, netRunRate: 30 });
  const leaderboard = await request(app)
    .get(base + '/tournaments/' + tournament._id + '/leaderboard?stat=sixes')
    .expect(200);
  expect(leaderboard.body.data.items[0]).toMatchObject({ value: 1, user: { _id: ownerId } });
});

it('supports single batting setup, scoring without keeper, and bowler change on wicket', async () => {
  const a = (
    await request(app)
      .get(base + '/teams/' + teamA._id)
      .expect(200)
  ).body.data.players;
  const b = teamB.players;
  const created = (
    await owner
      .post(base + '/matches')
      .send({
        teamA: teamA._id,
        teamB: teamB._id,
        visibility: 'public',
        scheduledAt: new Date().toISOString(),
        oversPerInnings: 2,
        playersPerSide: 2,
        venue: 'Box Turf',
        ballType: 'tennis',
        singleBatting: true,
        toss: { wonBy: teamA._id, decision: 'bat' },
      })
      .expect(201)
  ).body.data;
  const path = base + '/matches/' + created._id;
  await owner
    .patch(path + '/lineup')
    .send({
      teamA: [a[0]._id, a[2]._id],
      teamB: [b[0]._id, b[1]._id],
      opener: a[2]._id,
      bowler: b[0]._id,
      singleBatting: true,
    })
    .expect(200);
  await owner
    .post(path + '/actions')
    .send({ clientEventId: randomUUID(), action: { type: 'start' } })
    .expect(200);
  await owner
    .post(path + '/balls')
    .send({ clientEventId: randomUUID(), runsOffBat: 1 })
    .expect(201);
  const out = (
    await owner
      .post(path + '/balls?full=1')
      .send({
        clientEventId: randomUUID(),
        dismissalType: 'bowled',
        nextBatterId: a[0]._id,
      })
      .expect(201)
  ).body.data;
  expect(out.game.innings[0]).toMatchObject({
    striker: a[0]._id,
    nonStriker: null,
    keeper: null,
    needsBowler: true,
    wickets: 1,
  });
  await owner
    .post(path + '/actions')
    .send({ clientEventId: randomUUID(), action: { type: 'change-bowler', playerId: b[1]._id } })
    .expect(200);
  const done = (
    await owner
      .post(path + '/balls')
      .send({ clientEventId: randomUUID(), dismissalType: 'bowled' })
      .expect(201)
  ).body.data;
  expect(done.snapshot).toMatchObject({ status: 'innings-break' });
  expect(done.snapshot.innings[0]).toMatchObject({ wickets: 2, ended: true, endReason: 'all-out' });
});

it('creates, views, likes, saves, comments, edits, reports, and deletes Moments', async () => {
  const emptyFeed = await request(app)
    .get(base + '/moments')
    .expect(200);
  expect(emptyFeed.body.data.items).toEqual([]);
  const created = (
    await owner
      .post(base + '/moments')
      .send({
        caption: 'Big six over long-on',
        category: 'six',
        videoUrl: '/uploads/' + randomUUID() + '.mp4',
        thumbnailUrl: '/uploads/' + randomUUID() + '.jpg',
      })
      .expect(201)
  ).body.data;
  expect(created).toMatchObject({
    caption: 'Big six over long-on',
    category: 'six',
    liked: false,
    saved: false,
  });
  await owner
    .patch(base + '/moments/' + created._id)
    .send({ caption: 'Massive six over cover', category: 'six' })
    .expect(200);
  await request(app)
    .post(base + '/moments/' + created._id + '/view')
    .expect(200);
  const friend = request.agent(app);
  await friend
    .post(base + '/auth/register')
    .send({ name: 'Moment Fan', identity: 'fan@example.com', password: 'Password123!' })
    .expect(201);
  const liked = (await friend.post(base + '/moments/' + created._id + '/like').expect(200)).body
    .data;
  expect(liked).toMatchObject({ liked: true, likesCount: 1 });
  const saved = (await friend.post(base + '/moments/' + created._id + '/save').expect(200)).body
    .data;
  expect(saved).toMatchObject({ saved: true, savesCount: 1 });
  const savedFeed = (await friend.get(base + '/moments?saved=true').expect(200)).body.data;
  expect(savedFeed.items).toHaveLength(1);
  const commented = (
    await friend
      .post(base + '/moments/' + created._id + '/comments')
      .send({ text: 'Clean strike!' })
      .expect(201)
  ).body.data;
  expect(commented.commentsCount).toBe(1);
  const comments = (
    await request(app)
      .get(base + '/moments/' + created._id + '/comments')
      .expect(200)
  ).body.data;
  expect(comments.items[0]).toMatchObject({ text: 'Clean strike!' });
  await friend
    .post(base + '/moments/' + created._id + '/report')
    .send({ reason: 'spam' })
    .expect(200);
  const notes = (await owner.get(base + '/notifications').expect(200)).body.data;
  expect(notes.unreadCount).toBeGreaterThanOrEqual(2);
  expect(notes.items[0]).toMatchObject({ type: 'comment', momentId: created._id });
  await owner
    .post(base + '/notifications/read')
    .send({})
    .expect(200);
  const cleared = (await owner.get(base + '/notifications').expect(200)).body.data;
  expect(cleared.unreadCount).toBe(0);
  await friend.delete(base + '/moments/' + created._id).expect(403);
  await owner.delete(base + '/moments/' + created._id).expect(200);
});

it('returns real home summary, personal stats, leaderboard, join codes, requests, claims, and team joins', async () => {
  const counts = (await owner.get(base + '/matches/counts').expect(200)).body.data;
  expect(counts).toMatchObject({
    live: expect.any(Number),
    upcoming: expect.any(Number),
    completed: expect.any(Number),
  });
  expect(counts.hasInternational).toBeUndefined();

  const homeData = (await owner.get(base + '/home').expect(200)).body.data;
  expect(homeData).toMatchObject({
    counts: expect.objectContaining({ live: expect.any(Number) }),
    liveTicker: expect.any(Array),
  });

  const guestMe = (
    await request(app)
      .get(base + '/stats/me?range=season')
      .expect(200)
  ).body.data;
  expect(guestMe).toMatchObject({ matches: 0, runs: 0, wickets: 0 });

  const ownerMe = (await owner.get(base + '/stats/me?range=all').expect(200)).body.data;
  expect(ownerMe.matches).toBeGreaterThanOrEqual(1);
  expect(ownerMe.runs).toBeGreaterThanOrEqual(6);

  const board = (await owner.get(base + '/leaderboard?stat=runs&period=week').expect(200)).body
    .data;
  expect(board.me).toMatchObject({ value: expect.any(Number) });
  expect(Array.isArray(board.items)).toBe(true);

  const myTeams = (await owner.get(base + '/teams/mine').expect(200)).body.data;
  expect(myTeams.length).toBeGreaterThanOrEqual(1);
  expect(myTeams[0].inviteCode).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);

  // Create a match with a guest player, verify code, join request, and claim suggestion
  const joinMatch = (
    await owner
      .post(base + '/matches')
      .send({
        teamA: teamA._id,
        teamB: teamB._id,
        visibility: 'public',
        scheduledAt: new Date(Date.now() + 3600000).toISOString(),
        oversPerInnings: 4,
        playersPerSide: 2,
        venue: 'Neighborhood Turf',
        ballType: 'tennis',
      })
      .expect(201)
  ).body.data;
  expect(joinMatch.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);

  const preview = (
    await request(app)
      .get(base + '/join/' + joinMatch.code)
      .expect(200)
  ).body.data;
  expect(preview.match._id).toBe(joinMatch._id);

  const joiner = request.agent(app);
  await joiner
    .post(base + '/auth/register')
    .send({ name: 'Rohan Player', identity: 'rohan@example.com', password: 'Password123!' })
    .expect(201);

  const joinedTeam = (
    await joiner
      .post(base + '/teams/join')
      .send({ code: myTeams[0].inviteCode })
      .expect(200)
  ).body.data;
  expect(joinedTeam._id).toBe(myTeams[0]._id);

  await joiner
    .post(base + '/join/' + joinMatch.code)
    .send({ role: 'player', teamId: teamA._id })
    .expect(201);

  const reqs = (await owner.get(base + '/requests').expect(200)).body.data;
  expect(reqs.length).toBeGreaterThanOrEqual(1);
  await owner.post(base + '/requests/' + reqs[0]._id + '/approve').expect(200);
});
