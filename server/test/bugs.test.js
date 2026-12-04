import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { whatsappUrl } from '../../client/src/share.js';
import { createApp } from '../src/app.js';
import { fuzzyMatchName } from '../src/claimMatch.js';
import { localReplicaSet } from '../src/db.js';
import { Match, MatchRequest, MatchWatch, Team, BallEvent } from '../src/matchModels.js';
import { Follow, PasswordReset, RefreshSession, User } from '../src/models.js';
import { dispatchUpcomingReminders, Notification } from '../src/notifications.js';
import { MatchPlayerStats, periodStart, PlayerStats } from '../src/stats.js';
import { pointsTable, Tournament } from '../src/tournaments.js';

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
      MatchPlayerStats,
      PlayerStats,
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
});
