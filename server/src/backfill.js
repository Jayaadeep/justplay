import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { uniqueCode } from './codes.js';
import { connectDatabase } from './db.js';
import { Match, MatchWatch, Team } from './matchModels.js';
import { loadGame } from './scoring.js';
import { MatchPlayerStats, refreshMatchStats } from './stats.js';

export async function runBackfill() {
  await MatchPlayerStats.collection.dropIndex('matchId_1_userId_1').catch(() => {});
  await MatchPlayerStats.syncIndexes();
  const teams = await Team.find({
    $or: [{ inviteCode: { $exists: false } }, { inviteCode: null }],
  });
  for (const team of teams) {
    team.inviteCode = await uniqueCode(Team, 'inviteCode');
    await team.save();
  }

  const matches = await Match.find({}).sort({ createdAt: 1 });
  let updatedCodes = 0;
  let recomputed = 0;

  for (const match of matches) {
    let dirty = false;
    if (!match.code) {
      match.code = await uniqueCode(Match, 'code');
      dirty = true;
      updatedCodes += 1;
    }
    if (!match.scorerCode) {
      match.scorerCode = await uniqueCode(Match, 'scorerCode');
      dirty = true;
    }
    if (match.countsForStats === undefined) {
      match.countsForStats = true;
      dirty = true;
    }
    if (!match.type) {
      match.type = 'local';
      dirty = true;
    }
    const watchCount = await MatchWatch.countDocuments({ matchId: match._id });
    if (match.followersCount !== watchCount) {
      match.followersCount = watchCount;
      dirty = true;
    }
    if (dirty) await match.save();

    if (match.status === 'completed' && match.countsForStats !== false) {
      const game = await loadGame(match);
      await refreshMatchStats(match.toObject(), game, null);
      recomputed += 1;
    }
  }

  return {
    teamsUpdated: teams.length,
    matchesScanned: matches.length,
    codesAssigned: updatedCodes,
    completedMatchesRecomputed: recomputed,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const disconnect = await connectDatabase();
  try {
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    const summary = await runBackfill();
    console.info('Just Play backfill complete:', JSON.stringify(summary));
  } finally {
    await disconnect();
  }
}
