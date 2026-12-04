import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { localReplicaSet } from '../src/db.js';
import { Follow, PasswordReset, RefreshSession, User } from '../src/models.js';

let mongo;
let app;
let resetLink;
let user;
let browser;
const password = 'TakeTheSingle24';

beforeAll(async () => {
  mongo = await localReplicaSet();
  await mongoose.connect(mongo.getUri('auth_test'));
  await Promise.all([Follow, PasswordReset, RefreshSession, User].map((model) => model.init()));
  app = createApp({
    mailer: ({ link }) => {
      resetLink = link;
    },
  });
  browser = request.agent(app);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

describe('account and profile API', () => {
  it('validates credentials and registers an account with HTTP-only tokens', async () => {
    const invalid = await browser
      .post('/api/v1/auth/register')
      .send({ name: 'A', password: '123' });
    expect(invalid.status).toBe(422);
    const response = await browser
      .post('/api/v1/auth/register')
      .send({ name: 'Ravi Mehta', identity: 'Ravi@example.com', password });
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({ name: 'Ravi Mehta', email: 'ravi@example.com' });
    expect(response.body.data.passwordHash).toBeUndefined();
    const cookies = response.headers['set-cookie'];
    expect(cookies).toEqual([
      expect.stringContaining('Max-Age=900'),
      expect.stringContaining('Max-Age=604800'),
    ]);
    expect(cookies.every((cookie) => cookie.includes('HttpOnly'))).toBe(true);
    user = response.body.data;
  });

  it('shows editable private data to the owner and safe public data to guests', async () => {
    const patched = await browser
      .patch('/api/v1/users/me')
      .send({ username: 'ravi', city: 'Bengaluru', bio: '<>Plays on Saturdays' });
    expect(patched.status).toBe(200);
    const result = await request(app).get('/api/v1/users/' + user._id);
    expect(result.body.data).toMatchObject({
      username: 'ravi',
      city: 'Bengaluru',
      bio: 'Plays on Saturdays',
    });
    expect(result.body.data.email).toBeUndefined();
    expect((await request(app).get('/api/v1/users/search?q=Bengaluru')).body.data).toHaveLength(1);
  });

  it('resolves player profiles for handles that resemble API routes or IDs', async () => {
    for (const username of ['search', 'abcdef0123456789abcdef01']) {
      await browser.patch('/api/v1/users/me').send({ username }).expect(200);
      const result = await request(app)
        .get('/api/v1/users/profile/' + username)
        .expect(200);
      expect(result.body.data).toMatchObject({ _id: user._id, username });
      expect(result.body.data.email).toBeUndefined();
    }
    await request(app)
      .get('/api/v1/users/profile/' + user._id)
      .expect(200);
  });

  it('rotates refresh tokens and signs out', async () => {
    const response = await browser.post('/api/v1/auth/refresh');
    expect(response.status).toBe(200);
    expect(response.headers['set-cookie'][1]).toContain('HttpOnly');
    expect(await RefreshSession.countDocuments()).toBe(1);
    await browser.post('/api/v1/auth/logout').expect(200);
    await browser.get('/api/v1/users/me').expect(401);
    await browser.post('/api/v1/auth/refresh').expect(401);
  });

  it('supports single-use emailed reset links and invalidates old credentials', async () => {
    await browser
      .post('/api/v1/auth/login')
      .send({ identity: 'ravi@example.com', password })
      .expect(200);
    await browser
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'ravi@example.com' })
      .expect(200);
    const token = new URL(resetLink).searchParams.get('token');
    await browser
      .post('/api/v1/auth/reset-password')
      .send({ token, password: password + '!' })
      .expect(200);
    await browser.post('/api/v1/auth/reset-password').send({ token, password }).expect(410);
    await browser
      .post('/api/v1/auth/login')
      .send({ identity: 'ravi@example.com', password })
      .expect(401);
    await browser
      .post('/api/v1/auth/login')
      .send({ identity: 'ravi@example.com', password: password + '!' })
      .expect(200);
  });

  it('registers a phone account and prevents changes from another origin', async () => {
    const phone = request.agent(app);
    await phone
      .post('/api/v1/auth/register')
      .send({ name: 'Kiran Rao', identity: '+91 99999 33333', password })
      .expect(201);
    await phone
      .post('/api/v1/auth/register')
      .set('Origin', 'http://127.0.0.1:5173')
      .send({ name: 'Samira Ali', identity: '(555) 123-4567', password })
      .expect(201);
    await phone
      .post('/api/v1/auth/register')
      .send({ name: 'Dup User', identity: 'ravi@example.com', password })
      .expect(409);
    await phone
      .patch('/api/v1/users/me')
      .set('Origin', 'https://outside.example')
      .send({ name: 'Test' })
      .expect(403);
    const profilePath = '/api/v1/users/profile/' + user._id;
    const followPath = '/api/v1/users/' + user._id + '/follow';
    await phone.post(followPath).expect(200);
    const duplicate = await phone.post(followPath).expect(200);
    expect(duplicate.body.data).toMatchObject({ following: true, followersCount: 1 });
    expect((await phone.get(profilePath).expect(200)).body.data).toMatchObject({
      following: true,
      followersCount: 1,
    });
    const removed = await phone.delete(followPath).expect(200);
    expect(removed.body.data).toMatchObject({ following: false, followersCount: 0 });
    expect((await request(app).get(profilePath).expect(200)).body.data).toMatchObject({
      following: false,
      followersCount: 0,
    });
  });
});
