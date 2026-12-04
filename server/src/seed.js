import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { applyAction, createGame, gameDefinition } from '@just-play/cricket';
import { isProduction } from './config.js';
import { connectDatabase } from './db.js';
import { BallEvent, Match, Team } from './matchModels.js';
import { User } from './models.js';
import { Moment } from './moments.js';
import { refreshMatchStats } from './stats.js';
import { Tournament } from './tournaments.js';

const demoMoments = [
  ['Lofted straight down the ground for six!', 'six', 1],
  ['Clean bowled middle stump!', 'wicket', 2],
  ['Diving catch at deep midwicket', 'catch', 3],
  ['Direct hit from cover — run out!', 'run out', 4],
  ['Sharp yorker at the death', 'bowling', 5],
];

async function run() {
  if (isProduction && process.env.ALLOW_SEED !== 'true') {
    throw new Error('Refusing to run seed in production unless ALLOW_SEED=true.');
  }
  const disconnect = await connectDatabase();
  try {
    if (await Moment.exists({})) {
      console.info('Database already has demo data.');
      return;
    }
    const generatedPassword = randomBytes(12).toString('base64url');
    const passwordHash = await bcrypt.hash(generatedPassword, 10);
    console.info('Seeded demo accounts generated password:', generatedPassword);
    const [aaron, rohan] = await Promise.all([
      User.findOneAndUpdate(
        { username: 'demo_arjun' },
        {
          $setOnInsert: {
            name: 'Arjun Verma',
            username: 'demo_arjun',
            email: 'arjun.demo@justplay.local',
            passwordHash,
            city: 'Bengaluru',
            playerRole: 'batter',
            profileComplete: true,
          },
        },
        { upsert: true, new: true },
      ),
      User.findOneAndUpdate(
        { username: 'demo_rohan' },
        {
          $setOnInsert: {
            name: 'Rohan Nair',
            username: 'demo_rohan',
            email: 'rohan.demo@justplay.local',
            passwordHash,
            city: 'Bengaluru',
            playerRole: 'bowler',
            profileComplete: true,
          },
        },
        { upsert: true, new: true },
      ),
    ]);

    const falcons = await Team.create({
      name: 'Falcons CC',
      shortName: 'FCC',
      city: 'Bengaluru',
      createdBy: aaron._id,
      players: [
        { userId: aaron._id, role: 'batter' },
        { guestName: 'Vikram S', role: 'all-rounder' },
        { guestName: 'Karan M', role: 'bowler' },
        { guestName: 'Dev P', role: 'wicketkeeper' },
      ],
    });
    const tigers = await Team.create({
      name: 'Tigers XI',
      shortName: 'TGR',
      city: 'Bengaluru',
      createdBy: rohan._id,
      players: [
        { userId: rohan._id, role: 'bowler' },
        { guestName: 'Siddharth R', role: 'batter' },
        { guestName: 'Nikhil K', role: 'all-rounder' },
        { guestName: 'Aman G', role: 'wicketkeeper' },
      ],
    });

    const tournament = await Tournament.create({
      name: 'Cubbon Park Weekend Cup',
      format: 'league',
      teams: [falcons._id, tigers._id],
      createdBy: aaron._id,
    });

    const match = await Match.create({
      title: 'Sunday Morning Clash',
      teamA: falcons._id,
      teamB: tigers._id,
      scheduledAt: new Date(Date.now() + 86400000),
      venue: 'Cubbon Turf',
      city: 'Bengaluru',
      oversPerInnings: 6,
      playersPerSide: 4,
      maxOversPerBowler: 2,
      ballType: 'tennis',
      visibility: 'public',
      toss: { wonBy: falcons._id, decision: 'bat' },
      lineup: {
        teamA: falcons.players.map((p) => ({
          playerId: String(p._id),
          userId: p.userId,
          name: p.userId ? aaron.name : p.guestName,
          role: p.role,
        })),
        teamB: tigers.players.map((p) => ({
          playerId: String(p._id),
          userId: p.userId,
          name: p.userId ? rohan.name : p.guestName,
          role: p.role,
        })),
        opener: String(falcons.players[0]._id),
        nonStriker: String(falcons.players[1]._id),
        bowler: String(tigers.players[0]._id),
        keeper: String(tigers.players[3]._id),
      },
      scorers: [aaron._id],
      createdBy: aaron._id,
      tournamentId: tournament._id,
    });

    // Seed one completed single-batting showcase match
    const showcase = await Match.create({
      title: 'Evening Box Cricket',
      teamA: falcons._id,
      teamB: tigers._id,
      scheduledAt: new Date(),
      venue: 'Indiranagar Box',
      city: 'Bengaluru',
      oversPerInnings: 2,
      playersPerSide: 4,
      maxOversPerBowler: 1,
      singleBatting: true,
      ballType: 'tennis',
      visibility: 'public',
      toss: { wonBy: falcons._id, decision: 'bat' },
      lineup: {
        teamA: falcons.players.map((p) => ({
          playerId: String(p._id),
          userId: p.userId,
          name: p.userId ? aaron.name : p.guestName,
          role: p.role,
        })),
        teamB: tigers.players.map((p) => ({
          playerId: String(p._id),
          userId: p.userId,
          name: p.userId ? rohan.name : p.guestName,
          role: p.role,
        })),
        opener: String(falcons.players[0]._id),
        bowler: String(tigers.players[0]._id),
      },
      scorers: [aaron._id],
      createdBy: aaron._id,
    });

    let game = createGame(gameDefinition(showcase.toObject()));
    const actions = [
      { type: 'start' },
      { type: 'ball', runsOffBat: 6 },
      { type: 'ball', runsOffBat: 4 },
      { type: 'end-innings' },
      {
        type: 'open-innings',
        striker: String(tigers.players[0]._id),
        bowler: String(falcons.players[0]._id),
      },
      { type: 'ball', runsOffBat: 1 },
      { type: 'end-innings' },
    ];
    let seq = 0;
    for (const action of actions) {
      seq += 1;
      const step = applyAction(game, action, 'seed-' + seq);
      game = step.game;
      await BallEvent.create({
        matchId: showcase._id,
        scorerId: aaron._id,
        sequence: seq,
        inningsNumber: game.innings.at(-1)?.number || 1,
        clientEventId: '00000000-0000-4000-8000-00000000000' + seq,
        action,
      });
    }
    await Match.updateOne(
      { _id: showcase._id },
      {
        $set: {
          status: game.status,
          innings: game.innings,
          result: game.result,
          completedAt: new Date(),
          revision: seq,
        },
      },
    );
    await refreshMatchStats(showcase.toObject(), game);

    await Moment.insertMany(
      demoMoments.map(([caption, category, index]) => {
        const pad = String(index).padStart(2, '0');
        return {
          userId: index % 2 ? aaron._id : rohan._id,
          matchId: index <= 2 ? match._id : showcase._id,
          caption,
          category,
          videoUrl: '/demo/moment-' + pad + '.mp4',
          thumbnailUrl: '/demo/moment-' + pad + '.jpg',
          viewsCount: 120 + index * 37,
          likesCount: 14 + index * 5,
        };
      }),
    );
    console.info('Seeded demo players, teams, matches, tournament, and Moments.');
  } finally {
    await disconnect();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
