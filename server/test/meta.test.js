import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { localReplicaSet } from '../src/db.js';
import { Match, Team } from '../src/matchModels.js';
import { User } from '../src/models.js';
import { Moment } from '../src/moments.js';

let mongo;
let app;
let owner;
let ownerUser;
let teamA;
let teamB;

beforeAll(async () => {
  mongo = await localReplicaSet();
  await mongoose.connect(mongo.getUri('meta_test'));
  await Promise.all([User, Team, Match, Moment].map((model) => model.init()));
  app = createApp();
  owner = request.agent(app);
  ownerUser = (
    await owner
      .post('/api/v1/auth/register')
      .send({ name: 'Meta Owner', identity: 'meta@example.com', password: 'Password123!' })
      .expect(201)
  ).body.data;

  teamA = (
    await owner
      .post('/api/v1/teams')
      .send({ name: 'Meta Strikers', shortName: 'MST', city: 'Jaipur' })
      .expect(201)
  ).body.data;
  teamB = (
    await owner
      .post('/api/v1/teams')
      .send({ name: 'Pink Royals', shortName: 'PRY', city: 'Jaipur' })
      .expect(201)
  ).body.data;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

describe('Phase 5 crawler metadata and public-only guards', () => {
  it('renders OG/Twitter metadata for public matches and moments while hiding private/moderated resources', async () => {
    const publicMatch = await Match.create({
      title: 'Pink City <Derby>',
      teamA: teamA._id,
      teamB: teamB._id,
      scheduledAt: new Date(),
      venue: 'SMS Ground',
      city: 'Jaipur',
      oversPerInnings: 10,
      playersPerSide: 2,
      maxOversPerBowler: 2,
      ballType: 'leather',
      visibility: 'public',
      createdBy: ownerUser._id,
      scorers: [ownerUser._id],
      innings: [{ number: 1, runs: 84, wickets: 3 }],
    });
    const privateMatch = await Match.create({
      title: 'Secret Scrimmage',
      teamA: teamA._id,
      teamB: teamB._id,
      scheduledAt: new Date(),
      venue: 'Secret Backyard',
      city: 'Jaipur',
      oversPerInnings: 6,
      playersPerSide: 2,
      maxOversPerBowler: 2,
      ballType: 'tennis',
      visibility: 'private',
      createdBy: ownerUser._id,
      scorers: [ownerUser._id],
    });

    const pubMatchHtml = await request(app)
      .get(`/match/${publicMatch._id}`)
      .set('User-Agent', 'WhatsApp/2.23')
      .expect(200);
    expect(pubMatchHtml.text).toContain('Pink City &lt;Derby&gt;');
    expect(pubMatchHtml.text).toContain('og:title');
    expect(pubMatchHtml.text).toContain('twitter:card');
    expect(pubMatchHtml.text).toContain('84/3');
    expect(pubMatchHtml.text).toContain(`/api/v1/matches/${publicMatch._id}/og.png`);
    expect(pubMatchHtml.text).toContain(`/match/${publicMatch._id}`);

    const ogPngRes = await request(app)
      .get(`/api/v1/matches/${publicMatch._id}/og.png`)
      .expect(200);
    expect(ogPngRes.headers['content-type']).toContain('image/png');
    expect(Buffer.from(ogPngRes.body).subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    );

    const brandPngRes = await request(app).get('/og-default.png').expect(200);
    expect(brandPngRes.headers['content-type']).toContain('image/png');

    await request(app).get(`/api/v1/matches/${privateMatch._id}/og.png`).expect(404);

    const privMatchHtml = await request(app)
      .get(`/match/${privateMatch._id}`)
      .set('User-Agent', 'Twitterbot/1.0')
      .expect(200);
    expect(privMatchHtml.text).not.toContain('Secret Scrimmage');
    expect(privMatchHtml.text).not.toContain('Secret Backyard');
    expect(privMatchHtml.text).toContain('Just Play · Local cricket');

    const pubThumb = '/uploads/' + randomUUID() + '.jpg';
    const pubMoment = await Moment.create({
      userId: ownerUser._id,
      matchId: publicMatch._id,
      matchVisibility: 'public',
      caption: 'Massive last-ball boundary!',
      category: 'six',
      videoUrl: '/uploads/' + randomUUID() + '.mp4',
      thumbnailUrl: pubThumb,
    });
    const privMoment = await Moment.create({
      userId: ownerUser._id,
      matchId: privateMatch._id,
      matchVisibility: 'private',
      caption: 'Hidden private clip',
      category: 'wicket',
      videoUrl: '/uploads/' + randomUUID() + '.mp4',
      thumbnailUrl: '/uploads/' + randomUUID() + '.jpg',
    });

    const pubMomentHtml = await request(app)
      .get(`/moment/${pubMoment._id}`)
      .set('User-Agent', 'facebookexternalhit/1.1')
      .expect(200);
    expect(pubMomentHtml.text).toContain('Massive last-ball boundary!');
    expect(pubMomentHtml.text).toContain(pubThumb);

    const privMomentHtml = await request(app)
      .get(`/moment/${privMoment._id}`)
      .set('User-Agent', 'Slackbot-LinkExpanding 1.0')
      .expect(200);
    expect(privMomentHtml.text).not.toContain('Hidden private clip');
    expect(privMomentHtml.text).toContain('Just Play · Local cricket');
  });
});
