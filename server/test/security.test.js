import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { localReplicaSet } from '../src/db.js';
import { makeAdmin } from '../src/makeAdmin.js';
import {
  BallEvent,
  GuestDismissal,
  Match,
  MatchRequest,
  MatchWatch,
  Team,
} from '../src/matchModels.js';
import { Follow, PasswordReset, RefreshSession, User } from '../src/models.js';
import {
  Moment,
  MomentComment,
  MomentLike,
  MomentReport,
  MomentSave,
  MomentView,
} from '../src/moments.js';
import { Notification } from '../src/notifications.js';
import { MatchPlayerStats, PlayerStats } from '../src/stats.js';
import { Tournament } from '../src/tournaments.js';

let mongo;
let app;
let owner;
let ownerUser;
let other;
let otherUser;
let third;
let fourth;
let teamA;
let teamB;
const base = '/api/v1';

beforeAll(async () => {
  mongo = await localReplicaSet();
  await mongoose.connect(mongo.getUri('security_test'));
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
      MatchRequest,
      GuestDismissal,
      BallEvent,
      MatchPlayerStats,
      PlayerStats,
      Moment,
      MomentLike,
      MomentSave,
      MomentComment,
      MomentReport,
      MomentView,
      Notification,
    ].map((model) => model.init()),
  );
  app = createApp();

  owner = request.agent(app);
  other = request.agent(app);
  third = request.agent(app);
  fourth = request.agent(app);

  ownerUser = (
    await owner
      .post(base + '/auth/register')
      .send({ name: 'Owner Captain', identity: 'owner.sec@example.com', password: 'Password123!' })
      .expect(201)
  ).body.data;
  otherUser = (
    await other
      .post(base + '/auth/register')
      .send({ name: 'Other Player', identity: 'other.sec@example.com', password: 'Password123!' })
      .expect(201)
  ).body.data;
  await third
    .post(base + '/auth/register')
    .send({ name: 'Third Player', identity: 'third.sec@example.com', password: 'Password123!' })
    .expect(201);
  await fourth
    .post(base + '/auth/register')
    .send({ name: 'Fourth Player', identity: 'fourth.sec@example.com', password: 'Password123!' })
    .expect(201);

  teamA = (
    await owner
      .post(base + '/teams')
      .send({ name: 'Alpha CC', shortName: 'ALP', city: 'Pune' })
      .expect(201)
  ).body.data;
  teamB = (
    await other
      .post(base + '/teams')
      .send({ name: 'Beta XI', shortName: 'BET', city: 'Pune' })
      .expect(201)
  ).body.data;

  await owner
    .post(`${base}/teams/${teamA._id}/players`)
    .send({ userId: ownerUser._id, role: 'batter' })
    .expect(201);
  await owner
    .post(`${base}/teams/${teamA._id}/players`)
    .send({ guestName: 'Guest Alpha', role: 'bowler' })
    .expect(201);
  await other
    .post(`${base}/teams/${teamB._id}/players`)
    .send({ userId: otherUser._id, role: 'bowler' })
    .expect(201);
  await other
    .post(`${base}/teams/${teamB._id}/players`)
    .send({ guestName: 'Guest Beta', role: 'batter' })
    .expect(201);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

describe('Phase 1 security hardening', () => {
  it('hides inviteCode from non-owners, supports rotation, and enforces 60-player atomic cap on /teams/join', async () => {
    const publicList = (
      await request(app)
        .get(base + '/teams')
        .expect(200)
    ).body.data;
    expect(publicList.every((t) => t.inviteCode === undefined)).toBe(true);

    const publicDetail = (await other.get(`${base}/teams/${teamA._id}`).expect(200)).body.data;
    expect(publicDetail.inviteCode).toBeUndefined();

    const ownerDetail = (await owner.get(`${base}/teams/${teamA._id}`).expect(200)).body.data;
    expect(ownerDetail.inviteCode).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);

    await other.post(`${base}/teams/${teamA._id}/invite-code/rotate`).expect(403);
    const rotated = (await owner.post(`${base}/teams/${teamA._id}/invite-code/rotate`).expect(200))
      .body.data;
    expect(rotated.inviteCode).not.toBe(ownerDetail.inviteCode);

    // Fill a team to 60 and ensure /teams/join returns 409
    const capTeam = (
      await owner
        .post(base + '/teams')
        .send({ name: 'Cap Squad', shortName: 'CAP', city: 'Pune' })
        .expect(201)
    ).body.data;
    await Team.updateOne(
      { _id: capTeam._id },
      {
        $set: {
          players: Array.from({ length: 60 }, (_, idx) => ({
            guestName: `Filler ${idx}`,
            role: 'batter',
          })),
        },
      },
    );
    await third
      .post(base + '/teams/join')
      .send({ code: capTeam.inviteCode })
      .expect(409);
  });

  it('enforces POST /matches team membership and limits invite notifications to controlled teams', async () => {
    await third
      .post(base + '/matches')
      .send({
        teamA: teamA._id,
        teamB: teamB._id,
        visibility: 'public',
        scheduledAt: new Date(Date.now() + 3600000).toISOString(),
        oversPerInnings: 6,
        playersPerSide: 2,
        venue: 'City Ground',
        ballType: 'tennis',
      })
      .expect(403);

    const fullA = (await owner.get(`${base}/teams/${teamA._id}`).expect(200)).body.data;
    const fullB = (await other.get(`${base}/teams/${teamB._id}`).expect(200)).body.data;
    // Owner owns teamA only; match has teamB's otherUser in lineup, should NOT notify otherUser because owner doesn't control teamB
    await owner
      .post(base + '/matches')
      .send({
        teamA: teamA._id,
        teamB: teamB._id,
        visibility: 'public',
        scheduledAt: new Date(Date.now() + 7200000).toISOString(),
        oversPerInnings: 6,
        playersPerSide: 2,
        venue: 'Controlled Turf',
        ballType: 'tennis',
        toss: { wonBy: teamA._id, decision: 'bat' },
        lineup: {
          teamA: fullA.players.map((p) => p._id),
          teamB: fullB.players.map((p) => p._id),
          opener: fullA.players[0]._id,
          nonStriker: fullA.players[1]._id,
          bowler: fullB.players[0]._id,
          keeper: fullB.players[1]._id,
        },
      })
      .expect(201);

    const otherNotes = (await other.get(base + '/notifications').expect(200)).body.data.items;
    expect(otherNotes.some((n) => n.type === 'match')).toBe(false);
  });

  it('enforces request authorization, state machine 409s, arbitrary teamId rejection, and roster ownership on approval', async () => {
    const match = (
      await owner
        .post(base + '/matches')
        .send({
          teamA: teamA._id,
          teamB: teamB._id,
          visibility: 'public',
          scheduledAt: new Date(Date.now() + 3600000).toISOString(),
          oversPerInnings: 6,
          playersPerSide: 2,
          venue: 'Req Turf',
          ballType: 'tennis',
        })
        .expect(201)
    ).body.data;

    // Arbitrary team not in match rejected on creation
    const randomTeam = (
      await third
        .post(base + '/teams')
        .send({ name: 'Outsiders', shortName: 'OUT', city: 'Pune' })
        .expect(201)
    ).body.data;
    await third
      .post(`${base}/join/${match.code}`)
      .send({ role: 'player', teamId: randomTeam._id })
      .expect(422);

    // Join request for teamB (which owner does NOT own) -> approved adds only to lineup when upcoming, NOT teamB roster
    const createdReq = (
      await third
        .post(`${base}/join/${match.code}`)
        .send({ role: 'player', teamId: teamB._id })
        .expect(201)
    ).body.data.request;

    // Non-scorer gets 403 before status check even on valid request
    await other.post(`${base}/requests/${createdReq._id}/approve`).expect(403);
    await owner.post(`${base}/requests/${createdReq._id}/approve`).expect(200);

    // Double-approve and reject-after-approve both return 409 cleanly
    await other.post(`${base}/requests/${createdReq._id}/approve`).expect(403);
    await owner.post(`${base}/requests/${createdReq._id}/approve`).expect(409);
    await owner.post(`${base}/requests/${createdReq._id}/reject`).expect(409);

    const teamBAfter = await Team.findById(teamB._id).lean();
    expect(teamBAfter.players.some((p) => String(p.userId) === String(createdReq.userId))).toBe(
      false,
    );
  });

  it('prevents private match leaks across join codes, claims, moments, and leaderboards + enforces leaderboard integrity', async () => {
    const tA = (await owner.get(`${base}/teams/${teamA._id}`).expect(200)).body.data;
    const tB = (await other.get(`${base}/teams/${teamB._id}`).expect(200)).body.data;
    const priv = (
      await owner
        .post(base + '/matches')
        .send({
          teamA: teamA._id,
          teamB: teamB._id,
          visibility: 'private',
          scheduledAt: new Date().toISOString(),
          oversPerInnings: 6,
          playersPerSide: 2,
          venue: 'Secret Turf',
          ballType: 'tennis',
          toss: { wonBy: teamA._id, decision: 'bat' },
          lineup: {
            teamA: tA.players.map((p) => p._id),
            teamB: tB.players.map((p) => p._id),
            opener: tA.players[0]._id,
            nonStriker: tA.players[1]._id,
            bowler: tB.players[0]._id,
            keeper: tB.players[1]._id,
          },
        })
        .expect(201)
    ).body.data;

    // Private match hidden via /join/:code without shareToken
    await third.get(`${base}/join/${priv.code}`).expect(404);
    await third.post(`${base}/join/${priv.code}`).send({ role: 'viewer' }).expect(404);
    await third.get(`${base}/join/${priv.code}?token=${priv.shareToken}`).expect(200);
    await third
      .post(`${base}/join/${priv.code}`)
      .send({ role: 'viewer', token: priv.shareToken })
      .expect(200);

    // Reject external non-Cloudinary URL and .mov URL
    await owner
      .post(base + '/moments')
      .send({
        videoUrl: 'https://evil.example.com/attack.mp4',
        matchId: priv._id,
        category: 'six',
      })
      .expect(422);
    await owner
      .post(base + '/moments')
      .send({
        videoUrl: '/uploads/' + randomUUID() + '.mov',
        matchId: priv._id,
        category: 'six',
      })
      .expect(422);

    // Moment on private match is excluded from global/profile feed for non-scorers
    const privMoment = (
      await owner
        .post(base + '/moments')
        .send({
          videoUrl: '/uploads/' + randomUUID() + '.mp4',
          matchId: priv._id,
          category: 'six',
        })
        .expect(201)
    ).body.data;

    const guestFeed = (
      await request(app)
        .get(base + '/moments')
        .expect(200)
    ).body.data;
    expect(guestFeed.items.some((m) => m._id === privMoment._id)).toBe(false);

    const ownerFeed = (await owner.get(base + '/moments').expect(200)).body.data;
    const foundPriv = ownerFeed.items.find((m) => m._id === privMoment._id);
    expect(foundPriv).toBeTruthy();
    expect(foundPriv.matchId.scorers).toBeUndefined();

    // Score and complete private match
    const mPath = `${base}/matches/${priv._id}`;
    await owner
      .post(mPath + '/actions')
      .send({ clientEventId: randomUUID(), action: { type: 'start' } })
      .expect(200);
    await owner
      .post(mPath + '/balls')
      .send({ clientEventId: randomUUID(), runsOffBat: 6 })
      .expect(201);
    await owner
      .post(mPath + '/end-innings')
      .send({ clientEventId: randomUUID() })
      .expect(200);
    await owner
      .post(mPath + '/actions')
      .send({
        clientEventId: randomUUID(),
        action: {
          type: 'open-innings',
          striker: tB.players[0]._id,
          nonStriker: tB.players[1]._id,
          bowler: tA.players[0]._id,
          keeper: tA.players[1]._id,
        },
      })
      .expect(200);
    await owner
      .post(mPath + '/balls')
      .send({ clientEventId: randomUUID(), runsOffBat: 1 })
      .expect(201);
    await owner
      .post(mPath + '/end-innings')
      .send({ clientEventId: randomUUID() })
      .expect(200);

    // Private match excluded from /claims and /stats/players/:id recent for non-owners
    await third
      .post(base + '/claims')
      .send({ matchId: priv._id, playerId: tA.players[1]._id })
      .expect(404);

    const publicStats = (await third.get(`${base}/stats/players/${ownerUser._id}`).expect(200)).body
      .data;
    expect(publicStats.recent.some((r) => String(r.matchId) === priv._id)).toBe(false);

    const ownStats = (await owner.get(`${base}/stats/players/${ownerUser._id}`).expect(200)).body
      .data;
    expect(ownStats.recent.some((r) => String(r.matchId) === priv._id)).toBe(true);

    // Global leaderboard excludes private / <2 registered per side
    const lbBefore = (
      await request(app)
        .get(base + '/leaderboard?stat=runs&period=all')
        .expect(200)
    ).body.data;
    expect(lbBefore.items).toHaveLength(0);

    // Create a qualifying public >=5 overs & >=2 registered players per side match -> enters global leaderboard
    const regTeam1 = (
      await owner
        .post(base + '/teams')
        .send({ name: 'Reg One', shortName: 'RG1', city: 'Pune' })
        .expect(201)
    ).body.data;
    const regTeam2 = (
      await other
        .post(base + '/teams')
        .send({ name: 'Reg Two', shortName: 'RG2', city: 'Pune' })
        .expect(201)
    ).body.data;
    await owner
      .post(`${base}/teams/${regTeam1._id}/players`)
      .send({ userId: ownerUser._id, role: 'batter' })
      .expect(201);
    await third
      .post(base + '/teams/join')
      .send({ code: regTeam1.inviteCode })
      .expect(200);
    await other
      .post(`${base}/teams/${regTeam2._id}/players`)
      .send({ userId: otherUser._id, role: 'bowler' })
      .expect(201);
    await fourth
      .post(base + '/teams/join')
      .send({ code: regTeam2.inviteCode })
      .expect(200);

    const r1 = (await owner.get(`${base}/teams/${regTeam1._id}`).expect(200)).body.data.players;
    const r2 = (await other.get(`${base}/teams/${regTeam2._id}`).expect(200)).body.data.players;
    const qualMatch = (
      await owner
        .post(base + '/matches')
        .send({
          teamA: regTeam1._id,
          teamB: regTeam2._id,
          visibility: 'public',
          scheduledAt: new Date().toISOString(),
          oversPerInnings: 5,
          playersPerSide: 2,
          venue: 'Qual Ground',
          ballType: 'leather',
          toss: { wonBy: regTeam1._id, decision: 'bat' },
          lineup: {
            teamA: r1.map((p) => p._id),
            teamB: r2.map((p) => p._id),
            opener: r1[0]._id,
            nonStriker: r1[1]._id,
            bowler: r2[0]._id,
            keeper: r2[1]._id,
          },
        })
        .expect(201)
    ).body.data;

    const qPath = `${base}/matches/${qualMatch._id}`;
    await owner
      .post(qPath + '/actions')
      .send({ clientEventId: randomUUID(), action: { type: 'start' } })
      .expect(200);
    await owner
      .post(qPath + '/balls')
      .send({ clientEventId: randomUUID(), runsOffBat: 4 })
      .expect(201);
    await owner
      .post(qPath + '/end-innings')
      .send({ clientEventId: randomUUID() })
      .expect(200);
    await owner
      .post(qPath + '/actions')
      .send({
        clientEventId: randomUUID(),
        action: {
          type: 'open-innings',
          striker: r2[0]._id,
          nonStriker: r2[1]._id,
          bowler: r1[0]._id,
          keeper: r1[1]._id,
        },
      })
      .expect(200);
    await owner
      .post(qPath + '/balls')
      .send({ clientEventId: randomUUID(), runsOffBat: 1 })
      .expect(201);
    await owner
      .post(qPath + '/end-innings')
      .send({ clientEventId: randomUUID() })
      .expect(200);

    const lbAfter = (
      await request(app)
        .get(base + '/leaderboard?stat=runs&period=all')
        .expect(200)
    ).body.data;
    expect(lbAfter.items[0]).toMatchObject({ value: 4, user: { _id: ownerUser._id } });
  });

  it('dedupes moment views, uses cursor pagination, auto-hides on 3 reports, and enforces admin moderation', async () => {
    const m1 = (
      await owner
        .post(base + '/moments')
        .send({ videoUrl: '/uploads/' + randomUUID() + '.mp4', category: 'wicket' })
        .expect(201)
    ).body.data;
    const m2 = (
      await owner
        .post(base + '/moments')
        .send({ videoUrl: '/uploads/' + randomUUID() + '.mp4', category: 'four' })
        .expect(201)
    ).body.data;

    // Dedupe view per user
    const v1 = (await third.post(`${base}/moments/${m1._id}/view`).expect(200)).body.data;
    const v2 = (await third.post(`${base}/moments/${m1._id}/view`).expect(200)).body.data;
    expect(v1.viewsCount).toBe(1);
    expect(v2.viewsCount).toBe(1);

    // Cursor pagination returns distinct non-overlapping items
    const p1 = (
      await request(app)
        .get(base + '/moments?limit=1')
        .expect(200)
    ).body.data;
    expect(p1.items).toHaveLength(1);
    expect(p1.items[0]._id).toBe(m2._id);
    expect(p1.nextCursor).toBeTruthy();

    const p2 = (
      await request(app)
        .get(`${base}/moments?limit=1&cursor=${encodeURIComponent(p1.nextCursor)}`)
        .expect(200)
    ).body.data;
    expect(p2.items[0]._id).toBe(m1._id);

    // 3 distinct reports auto-hide moment
    await other.post(`${base}/moments/${m1._id}/report`).send({ reason: 'spam' }).expect(200);
    await third.post(`${base}/moments/${m1._id}/report`).send({ reason: 'spam' }).expect(200);
    const thirdReport = (
      await fourth
        .post(`${base}/moments/${m1._id}/report`)
        .send({ reason: 'misleading' })
        .expect(200)
    ).body.data;
    expect(thirdReport.hidden).toBe(true);

    await request(app).get(`${base}/moments/${m1._id}`).expect(404);
    const feedAfterHide = (
      await request(app)
        .get(base + '/moments')
        .expect(200)
    ).body.data;
    expect(feedAfterHide.items.some((x) => x._id === m1._id)).toBe(false);

    // Admin endpoints require isAdmin
    await other.get(base + '/admin/reports').expect(403);
    await makeAdmin(ownerUser.username);
    const reports = (await owner.get(base + '/admin/reports').expect(200)).body.data;
    expect(reports.some((r) => r.moment._id === m1._id && r.reportCount === 3)).toBe(true);
    await owner.delete(`${base}/admin/moments/${m1._id}`).expect(200);
  });
});
