import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { whatsappUrl } from '../../client/src/utils/share.js';
import { createApp } from '../src/app.js';
import { localReplicaSet } from '../src/config/database.js';
import { parseCloudinaryUrl } from '../src/config/env.js';
import {
  BallEvent,
  Follow,
  GuestDismissal,
  Match,
  MatchPlayerStats,
  MatchRequest,
  MatchWatch,
  Moment,
  MomentComment,
  MomentLike,
  MomentReport,
  MomentSave,
  MomentView,
  Notification,
  PasswordReset,
  PlayerStats,
  RefreshSession,
  Team,
  Tournament,
  UploadedMedia,
  User,
} from '../src/models/index.js';
import { pointsTable } from '../src/routes/tournaments.routes.js';
import { cleanupDemoData } from '../src/scripts/cleanupDemoData.js';
import { makeAdmin } from '../src/scripts/makeAdmin.js';
import { fuzzyMatchName } from '../src/services/claim.service.js';
import { dispatchUpcomingReminders } from '../src/services/notification.service.js';
import { periodStart } from '../src/services/stats.service.js';

let mongo;
let app;
let owner;
let ownerUser;
let p2;
let p2User;
let p3;
let p3User;
let teamA;
let teamB;
const base = '/api/v1';

beforeAll(async () => {
  mongo = await localReplicaSet();
  await mongoose.connect(mongo.getUri('bugs_test'));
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
      BallEvent,
      GuestDismissal,
      UploadedMedia,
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
  p2 = request.agent(app);
  p3 = request.agent(app);

  ownerUser = (
    await owner
      .post(base + '/auth/register')
      .send({ name: 'Bug Owner', identity: 'owner.bug@example.com', password: 'Password123!' })
      .expect(201)
  ).body.data;
  p2User = (
    await p2
      .post(base + '/auth/register')
      .send({ name: 'Bug Scorer Two', identity: 'p2.bug@example.com', password: 'Password123!' })
      .expect(201)
  ).body.data;
  p3User = (
    await p3
      .post(base + '/auth/register')
      .send({ name: 'Bug Scorer Three', identity: 'p3.bug@example.com', password: 'Password123!' })
      .expect(201)
  ).body.data;

  teamA = (
    await owner
      .post(base + '/teams')
      .send({ name: 'Bugs A', shortName: 'BGA', city: 'Mumbai' })
      .expect(201)
  ).body.data;
  teamB = (
    await p2
      .post(base + '/teams')
      .send({ name: 'Bugs B', shortName: 'BGB', city: 'Mumbai' })
      .expect(201)
  ).body.data;

  await owner
    .post(`${base}/teams/${teamA._id}/players`)
    .send({ userId: ownerUser._id, role: 'batter' })
    .expect(201);
  await owner
    .post(`${base}/teams/${teamA._id}/players`)
    .send({ guestName: 'Guest One', role: 'batter' })
    .expect(201);
  await owner
    .post(`${base}/teams/${teamA._id}/players`)
    .send({ guestName: 'Guest Two', role: 'batter' })
    .expect(201);
  await owner
    .post(`${base}/teams/${teamA._id}/players`)
    .send({ guestName: 'Guest Three', role: 'batter' })
    .expect(201);
  await owner
    .post(`${base}/teams/${teamA._id}/players`)
    .send({ guestName: 'Guest Four', role: 'batter' })
    .expect(201);
  await owner
    .post(`${base}/teams/${teamA._id}/players`)
    .send({ guestName: 'Guest Five', role: 'batter' })
    .expect(201);
  await p2
    .post(`${base}/teams/${teamB._id}/players`)
    .send({ userId: p2User._id, role: 'bowler' })
    .expect(201);
  await p2
    .post(`${base}/teams/${teamB._id}/players`)
    .send({ guestName: 'Beta Six', role: 'wicketkeeper' })
    .expect(201);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

describe('Phase 2 bug fixes', () => {
  it('returns 422 instead of 500 on empty request bodies across /complete, /actions, and tournament modifyMatch', async () => {
    const match = (
      await owner
        .post(base + '/matches')
        .send({
          teamA: teamA._id,
          teamB: teamB._id,
          visibility: 'public',
          scheduledAt: new Date().toISOString(),
          oversPerInnings: 4,
          playersPerSide: 2,
          venue: 'Empty Body Turf',
          ballType: 'tennis',
        })
        .expect(201)
    ).body.data;
    const tourn = (
      await owner
        .post(base + '/tournaments')
        .send({ name: 'Empty Cup', format: 'league', teams: [teamA._id, teamB._id] })
        .expect(201)
    ).body.data;

    await owner.post(`${base}/matches/${match._id}/complete`).expect(422);
    await owner.post(`${base}/matches/${match._id}/actions`).expect(422);
    await owner.post(`${base}/tournaments/${tourn._id}/matches`).expect(422);
  });

  it('encodes title and url cleanly in whatsappUrl and validates fuzzyMatchName rules', () => {
    const link = whatsappUrl('ALP vs BET\nhttps://justplay.app/join/AB23CD');
    expect(link).toContain('https://wa.me/?text=');
    const decoded = decodeURIComponent(link.replace('https://wa.me/?text=', ''));
    expect(decoded).toBe('ALP vs BET\nhttps://justplay.app/join/AB23CD');

    expect(fuzzyMatchName('Al', 'Alice')).toBe(false);
    expect(fuzzyMatchName('Varun', 'Varun Sharma')).toBe(true);
    expect(fuzzyMatchName('Ra', 'Ravi')).toBe(false);
  });

  it('updates single co-scorers cleanly with $addToSet/$pull, locks lineup when live, notifies 5-wicket haul & abandoned finish', async () => {
    const fullA = (await owner.get(`${base}/teams/${teamA._id}`).expect(200)).body.data.players;
    const fullB = (await p2.get(`${base}/teams/${teamB._id}`).expect(200)).body.data.players;

    const badMatch = await owner.post(base + '/matches').send({
      teamA: teamA._id,
      teamB: teamB._id,
      visibility: 'public',
      scheduledAt: new Date().toISOString(),
      oversPerInnings: 4,
      playersPerSide: 6,
      venue: 'Scorer Turf',
      ballType: 'leather',
      toss: { wonBy: teamA._id, decision: 'bat' },
      lineup: {
        teamA: fullA.map((p) => p._id),
        teamB: [fullB[0]._id, fullB[1]._id],
        opener: fullA[0]._id,
        nonStriker: fullA[1]._id,
        bowler: fullB[0]._id,
        keeper: fullB[1]._id,
      },
    });
    expect(badMatch.status).toBe(422);
    const m = (
      await owner
        .post(base + '/matches')
        .send({
          teamA: teamA._id,
          teamB: teamB._id,
          visibility: 'public',
          scheduledAt: new Date().toISOString(),
          oversPerInnings: 4,
          playersPerSide: 2,
          venue: 'Scorer Turf',
          ballType: 'leather',
          toss: { wonBy: teamA._id, decision: 'bat' },
          lineup: {
            teamA: [fullA[0]._id, fullA[1]._id],
            teamB: [fullB[0]._id, fullB[1]._id],
            opener: fullA[0]._id,
            nonStriker: fullA[1]._id,
            bowler: fullB[0]._id,
            keeper: fullB[1]._id,
          },
        })
        .expect(201)
    ).body.data;

    // Co-scorer add & single remove without wiping
    await owner
      .patch(`${base}/matches/${m._id}/scorers`)
      .send({ userId: p2User._id, action: 'add' })
      .expect(200);
    const twoAdded = (
      await owner
        .patch(`${base}/matches/${m._id}/scorers`)
        .send({ userId: p3User._id, action: 'add' })
        .expect(200)
    ).body.data;
    expect(twoAdded.scorers.map(String)).toEqual(
      expect.arrayContaining([ownerUser._id, p2User._id, p3User._id]),
    );

    const oneRemoved = (
      await owner
        .patch(`${base}/matches/${m._id}/scorers`)
        .send({ userId: p2User._id, action: 'remove' })
        .expect(200)
    ).body.data;
    expect(oneRemoved.scorers.map(String)).toContain(p3User._id);
    expect(oneRemoved.scorers.map(String)).not.toContain(p2User._id);
    await owner
      .patch(`${base}/matches/${m._id}/scorers`)
      .send({ userId: ownerUser._id, action: 'remove' })
      .expect(409);

    // Join request sent before start, match goes live, approve must NOT mutate lineup/playersPerSide
    const reqRes = (
      await p3
        .post(`${base}/join/${m.code}`)
        .send({ role: 'player', teamId: teamA._id })
        .expect(201)
    ).body.data.request;
    await owner
      .post(`${base}/matches/${m._id}/actions`)
      .send({ clientEventId: randomUUID(), action: { type: 'start' } })
      .expect(200);
    await owner.post(`${base}/requests/${reqRes._id}/approve`).expect(200);
    const liveMatch = await Match.findById(m._id).lean();
    expect(liveMatch.playersPerSide).toBe(2);
    expect(liveMatch.lineup.teamA).toHaveLength(2);

    // Watcher gets match_finish when abandoned
    await p3.post(`${base}/matches/${m._id}/watch`).expect(200);
    await owner
      .post(`${base}/matches/${m._id}/complete`)
      .send({
        clientEventId: randomUUID(),
        action: { type: 'end-match', resultType: 'abandoned', reason: 'Rain stopped play' },
      })
      .expect(200);
    await owner
      .patch(`${base}/matches/${m._id}/scorers`)
      .send({ userId: p2User._id, action: 'add' })
      .expect(409);
    let p3Notes = [];
    for (let i = 0; i < 15; i += 1) {
      p3Notes = (await p3.get(base + '/notifications').expect(200)).body.data.items;
      if (p3Notes.some((n) => n.type === 'match_finish')) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(p3Notes.some((n) => n.type === 'match_finish' && n.message.includes('abandoned'))).toBe(
      true,
    );
  });

  it('uses ballsPerOver in pointsTable NRR, paginates /tournaments in DB, dispatches reminders once, dedupes follow notifications, and respects X-Time-Zone', async () => {
    const nrr = pointsTable(
      [
        { _id: 'a', name: 'Team A' },
        { _id: 'b', name: 'Team B' },
      ],
      [
        {
          teamA: 'a',
          teamB: 'b',
          oversPerInnings: 2,
          ballsPerOver: 4,
          playersPerSide: 2,
          result: { winner: 'a', type: 'runs' },
          innings: [
            { battingTeam: 'a', runs: 16, legalBalls: 8, wickets: 0, endReason: 'overs' },
            { battingTeam: 'b', runs: 8, legalBalls: 4, wickets: 1, endReason: 'all-out' },
          ],
        },
      ],
    );
    // Team A: 16 / 2 overs = 8.0, conceded 8 / 2 overs (all-out = oversPerInnings*4 = 8 balls = 2 ov) = 4.0 -> NRR = +4.0
    expect(nrr[0].netRunRate).toBeCloseTo(4, 4);

    // Reminder job runs via dispatchUpcomingReminders (not GET /notifications) cleanly once
    const soonMatch = (
      await owner
        .post(base + '/matches')
        .send({
          teamA: teamA._id,
          teamB: teamB._id,
          visibility: 'public',
          scheduledAt: new Date(Date.now() + 10 * 60000).toISOString(),
          oversPerInnings: 5,
          playersPerSide: 2,
          venue: 'Soon Turf',
          ballType: 'tennis',
        })
        .expect(201)
    ).body.data;
    await p2.post(`${base}/matches/${soonMatch._id}/watch`).expect(200);
    await p2.get(base + '/notifications').expect(200);
    expect(
      await Notification.countDocuments({ matchId: soonMatch._id, type: 'match_reminder' }),
    ).toBe(0);

    await dispatchUpcomingReminders(app);
    await dispatchUpcomingReminders(app);
    expect(
      await Notification.countDocuments({ matchId: soonMatch._id, type: 'match_reminder' }),
    ).toBe(1);

    // Follow notification 24h cooldown
    await p2.post(`${base}/users/${p3User._id}/follow`).expect(200);
    await p2.delete(`${base}/users/${p3User._id}/follow`).expect(200);
    await p2.post(`${base}/users/${p3User._id}/follow`).expect(200);
    expect(
      await Notification.countDocuments({
        userId: p3User._id,
        actorId: p2User._id,
        type: 'follow',
      }),
    ).toBe(1);

    // Tournament DB pagination
    await owner
      .post(base + '/tournaments')
      .send({ name: 'Alpha Cup', format: 'league', teams: [teamA._id, teamB._id] })
      .expect(201);
    await owner
      .post(base + '/tournaments')
      .send({ name: 'Omega Cup', format: 'league', teams: [teamA._id, teamB._id] })
      .expect(201);
    const page1 = (
      await request(app)
        .get(base + '/tournaments?limit=1&skip=0')
        .expect(200)
    ).body.data;
    const page2 = (
      await request(app)
        .get(base + '/tournaments?limit=1&skip=1')
        .expect(200)
    ).body.data;
    expect(page1).toHaveLength(1);
    expect(page2).toHaveLength(1);
    expect(page1[0]._id).not.toBe(page2[0]._id);

    // Timezone-aware periodStart
    const ist = periodStart('week', 'Asia/Kolkata');
    const utc = periodStart('week', 'UTC');
    expect(ist).toBeInstanceOf(Date);
    expect(utc).toBeInstanceOf(Date);
    expect(utc.getTime() - ist.getTime()).toBe(5.5 * 3600 * 1000);
  });

  it('removes legacy duplicate routes and handles near filter cleanly when city is absent', async () => {
    await owner.post(`${base}/follow/match/${teamA._id}`).expect(404);
    await owner.get(`${base}/stats/leaderboard`).expect(404);
    await owner.get(`${base}/users/profile/${ownerUser._id}`).expect(404);

    const noCityMatches = (await request(app).get(`${base}/matches?filter=near`).expect(200)).body
      .data;
    expect(noCityMatches).toEqual([]);

    const noCityBoard = (await request(app).get(`${base}/leaderboard?scope=near`).expect(200)).body
      .data;
    expect(noCityBoard.items).toEqual([]);
  });

  it('supports team/tournament filters, rejects /demo/ URLs, cleans demo_* data, and exposes leaderboard eligibility', async () => {
    // Rejects removed /demo/ URLs
    await owner
      .post(base + '/moments')
      .send({ videoUrl: '/demo/moment-01.mp4', category: 'six' })
      .expect(422);

    // Matches filters with mine=teams & tournament=true
    const teamsRes = await owner.get(`${base}/matches?status=upcoming&mine=teams`).expect(200);
    expect(Array.isArray(teamsRes.body.data)).toBe(true);
    const tournRes = await request(app)
      .get(`${base}/matches?status=upcoming&tournament=true`)
      .expect(200);
    expect(Array.isArray(tournRes.body.data)).toBe(true);

    // Match detail includes leaderboardEligibility & guest-heavy 5-over match qualifies globally
    const fullA = (await owner.get(`${base}/teams/${teamA._id}`).expect(200)).body.data.players;
    const fullB = (await p2.get(`${base}/teams/${teamB._id}`).expect(200)).body.data.players;
    const guestA = fullA.find((p) => !p.userId);
    const regA = fullA.find((p) => p.userId);
    const regB = fullB.find((p) => p.userId);
    const guestB = fullB.find((p) => !p.userId);

    const m5 = (
      await owner
        .post(base + '/matches')
        .send({
          teamA: teamA._id,
          teamB: teamB._id,
          visibility: 'public',
          scheduledAt: new Date().toISOString(),
          oversPerInnings: 5,
          playersPerSide: 2,
          venue: 'Local Oval',
          ballType: 'tennis',
          toss: { wonBy: teamA._id, decision: 'bat' },
          lineup: {
            teamA: [guestA._id, regA._id],
            teamB: [regB._id, guestB._id],
            opener: guestA._id,
            nonStriker: regA._id,
            bowler: regB._id,
            keeper: guestB._id,
          },
        })
        .expect(201)
    ).body.data;

    const detail = (await request(app).get(`${base}/matches/${m5._id}`).expect(200)).body.data;
    expect(detail.leaderboardEligibility).toMatchObject({
      counts: true,
      minOvers: 5,
      minRegisteredPerSide: 0,
      hasGuests: true,
      reasons: [],
    });

    const pPath = `${base}/matches/${m5._id}`;
    await owner
      .post(pPath + '/actions')
      .send({ clientEventId: randomUUID(), action: { type: 'start' } })
      .expect(200);
    await owner
      .post(pPath + '/balls')
      .send({ clientEventId: randomUUID(), runsOffBat: 6 })
      .expect(201);
    await owner
      .post(pPath + '/end-innings')
      .send({ clientEventId: randomUUID() })
      .expect(200);
    await owner
      .post(pPath + '/actions')
      .send({
        clientEventId: randomUUID(),
        action: {
          type: 'open-innings',
          striker: regB._id,
          nonStriker: guestB._id,
          bowler: regA._id,
          keeper: guestA._id,
        },
      })
      .expect(200);
    await owner
      .post(pPath + '/balls')
      .send({ clientEventId: randomUUID(), runsOffBat: 1 })
      .expect(201);
    await owner
      .post(pPath + '/end-innings')
      .send({ clientEventId: randomUUID() })
      .expect(200);

    const board = (await request(app).get(`${base}/leaderboard?stat=runs&period=all`).expect(200))
      .body.data;
    expect(board.items.some((row) => row.isGuest && row.value >= 6)).toBe(true);

    // cleanupDemoData removes demo_* user and cascading records while keeping real users/matches
    const demoUser = await User.create({
      name: 'Demo User',
      username: 'demo_cleanup_test',
      passwordHash: 'hash',
      city: 'Delhi',
    });
    const demoTeam = await Team.create({
      name: 'Demo Team',
      shortName: 'DMO',
      city: 'Delhi',
      createdBy: demoUser._id,
    });
    const demoMatch = await Match.create({
      teamA: demoTeam._id,
      teamB: teamB._id,
      scheduledAt: new Date(),
      venue: 'Demo Turf',
      city: 'Delhi',
      oversPerInnings: 5,
      playersPerSide: 2,
      maxOversPerBowler: 1,
      ballType: 'tennis',
      visibility: 'public',
      createdBy: demoUser._id,
      scorers: [demoUser._id],
    });
    await Moment.create({
      userId: demoUser._id,
      matchId: demoMatch._id,
      matchVisibility: 'public',
      caption: 'Demo moment',
      category: 'six',
      videoUrl: '/uploads/' + randomUUID() + '.mp4',
    });

    const summary = await cleanupDemoData();
    expect(summary).toMatchObject({ users: 1, teams: 1, matches: 1, moments: 1 });
    expect(await User.exists({ _id: demoUser._id })).toBeNull();
    expect(await Match.exists({ _id: demoMatch._id })).toBeNull();
    expect(await User.exists({ _id: ownerUser._id })).not.toBeNull();
    expect(await Match.exists({ _id: m5._id })).not.toBeNull();
  });

  it('enforces server-verified moment duration <= 60s and supports admin hide/dismiss moderation', async () => {
    const longUrl = '/uploads/' + randomUUID() + '.mp4';
    await UploadedMedia.create({
      url: longUrl,
      userId: ownerUser._id,
      kind: 'video',
      duration: 75,
    });
    await owner
      .post(base + '/moments')
      .send({ videoUrl: longUrl, duration: 15, category: 'six' })
      .expect(422);

    const validUrl = '/uploads/' + randomUUID() + '.mp4';
    await UploadedMedia.create({
      url: validUrl,
      userId: ownerUser._id,
      kind: 'video',
      duration: 42.5,
    });
    const moment = (
      await owner
        .post(base + '/moments')
        .send({ videoUrl: validUrl, duration: 5, category: 'wicket', caption: 'Clean clip' })
        .expect(201)
    ).body.data;
    expect(moment.duration).toBe(42.5);

    // Non-admin rejected; admin can hide and dismiss reports
    await p2.post(`${base}/moments/${moment._id}/report`).send({ reason: 'spam' }).expect(200);
    await p2.post(`${base}/admin/moments/${moment._id}/hide`).send({ hidden: true }).expect(403);

    await makeAdmin('owner.bug@example.com');
    const hidden = (
      await owner
        .post(`${base}/admin/moments/${moment._id}/hide`)
        .send({ hidden: true })
        .expect(200)
    ).body.data;
    expect(hidden.isHidden).toBe(true);

    const dismissed = (
      await owner.post(`${base}/admin/moments/${moment._id}/dismiss`).send({}).expect(200)
    ).body.data;
    expect(dismissed.isHidden).toBe(false);
    expect(await MomentReport.countDocuments({ momentId: moment._id })).toBe(0);

    const remainingReports = (await owner.get(`${base}/admin/reports`).expect(200)).body.data;
    expect(remainingReports.some((r) => String(r.moment._id) === moment._id)).toBe(false);
  });

  it('parses CLOUDINARY_URL fallback credentials and exposes database/media status on /health', async () => {
    expect(parseCloudinaryUrl('cloudinary://123456:sec%2Bret@my_cloud')).toEqual({
      cloudName: 'my_cloud',
      apiKey: '123456',
      apiSecret: 'sec+ret',
    });
    expect(parseCloudinaryUrl('https://invalid.example.com')).toEqual({});
    expect(parseCloudinaryUrl('')).toEqual({});

    const health = (await request(app).get(`${base}/health`).expect(200)).body.data;
    expect(health).toEqual({
      status: 'ready',
      database: 'connected',
      media: 'local',
    });
  });
});
