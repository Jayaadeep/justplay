import { fileURLToPath } from 'node:url';
import { connectDatabase } from './db.js';
import { BallEvent, GuestDismissal, Match, MatchRequest, MatchWatch, Team } from './matchModels.js';
import { EmailVerification, Follow, PasswordReset, RefreshSession, User } from './models.js';
import {
  Moment,
  MomentComment,
  MomentLike,
  MomentReport,
  MomentSave,
  MomentView,
} from './moments.js';
import { Notification } from './notifications.js';
import { MatchPlayerStats, PlayerStats } from './stats.js';
import { Tournament } from './tournaments.js';

export async function cleanupDemoData() {
  const demoUsers = await User.find({ username: /^demo_/i })
    .select('_id')
    .lean();
  const userIds = demoUsers.map((u) => u._id);

  if (!userIds.length) {
    return { users: 0, teams: 0, tournaments: 0, matches: 0, moments: 0 };
  }

  const [demoTeams, demoTournaments] = await Promise.all([
    Team.find({ createdBy: { $in: userIds } })
      .select('_id')
      .lean(),
    Tournament.find({ createdBy: { $in: userIds } })
      .select('_id')
      .lean(),
  ]);
  const teamIds = demoTeams.map((t) => t._id);
  const tournamentIds = demoTournaments.map((t) => t._id);

  const demoMatches = await Match.find({
    $or: [
      { createdBy: { $in: userIds } },
      ...(teamIds.length ? [{ teamA: { $in: teamIds } }, { teamB: { $in: teamIds } }] : []),
    ],
  })
    .select('_id')
    .lean();
  const matchIds = demoMatches.map((m) => m._id);

  const demoMoments = await Moment.find({
    $or: [
      { userId: { $in: userIds } },
      ...(matchIds.length ? [{ matchId: { $in: matchIds } }] : []),
    ],
  })
    .select('_id')
    .lean();
  const momentIds = demoMoments.map((m) => m._id);

  await Promise.all([
    momentIds.length ? MomentLike.deleteMany({ momentId: { $in: momentIds } }) : Promise.resolve(),
    momentIds.length ? MomentSave.deleteMany({ momentId: { $in: momentIds } }) : Promise.resolve(),
    momentIds.length
      ? MomentComment.deleteMany({ momentId: { $in: momentIds } })
      : Promise.resolve(),
    momentIds.length
      ? MomentReport.deleteMany({ momentId: { $in: momentIds } })
      : Promise.resolve(),
    momentIds.length ? MomentView.deleteMany({ momentId: { $in: momentIds } }) : Promise.resolve(),
    MomentLike.deleteMany({ userId: { $in: userIds } }),
    MomentSave.deleteMany({ userId: { $in: userIds } }),
    MomentComment.deleteMany({ userId: { $in: userIds } }),
    MomentReport.deleteMany({ userId: { $in: userIds } }),
    MomentView.deleteMany({ userId: { $in: userIds } }),
    matchIds.length ? BallEvent.deleteMany({ matchId: { $in: matchIds } }) : Promise.resolve(),
    matchIds.length ? MatchWatch.deleteMany({ matchId: { $in: matchIds } }) : Promise.resolve(),
    matchIds.length ? MatchRequest.deleteMany({ matchId: { $in: matchIds } }) : Promise.resolve(),
    matchIds.length ? GuestDismissal.deleteMany({ matchId: { $in: matchIds } }) : Promise.resolve(),
    matchIds.length
      ? MatchPlayerStats.deleteMany({ matchId: { $in: matchIds } })
      : Promise.resolve(),
    MatchWatch.deleteMany({ userId: { $in: userIds } }),
    MatchRequest.deleteMany({ userId: { $in: userIds } }),
    GuestDismissal.deleteMany({ userId: { $in: userIds } }),
    MatchPlayerStats.deleteMany({ userId: { $in: userIds } }),
    PlayerStats.deleteMany({ userId: { $in: userIds } }),
    Notification.deleteMany({
      $or: [
        { userId: { $in: userIds } },
        { actorId: { $in: userIds } },
        ...(matchIds.length ? [{ matchId: { $in: matchIds } }] : []),
        ...(momentIds.length ? [{ momentId: { $in: momentIds } }] : []),
        ...(tournamentIds.length ? [{ tournamentId: { $in: tournamentIds } }] : []),
      ],
    }),
    Follow.deleteMany({
      $or: [{ followerId: { $in: userIds } }, { followingId: { $in: userIds } }],
    }),
    RefreshSession.deleteMany({ userId: { $in: userIds } }),
    PasswordReset.deleteMany({ userId: { $in: userIds } }),
    EmailVerification.deleteMany({ userId: { $in: userIds } }),
  ]);

  const [momentsRes, matchesRes, tournamentsRes, teamsRes, usersRes] = await Promise.all([
    momentIds.length
      ? Moment.deleteMany({ _id: { $in: momentIds } })
      : Promise.resolve({ deletedCount: 0 }),
    matchIds.length
      ? Match.deleteMany({ _id: { $in: matchIds } })
      : Promise.resolve({ deletedCount: 0 }),
    tournamentIds.length
      ? Tournament.deleteMany({ _id: { $in: tournamentIds } })
      : Promise.resolve({ deletedCount: 0 }),
    teamIds.length
      ? Team.deleteMany({ _id: { $in: teamIds } })
      : Promise.resolve({ deletedCount: 0 }),
    User.deleteMany({ _id: { $in: userIds } }),
  ]);

  await Promise.all([
    Team.updateMany(
      { 'players.userId': { $in: userIds } },
      { $pull: { players: { userId: { $in: userIds } } } },
    ),
    teamIds.length
      ? Tournament.updateMany({ teams: { $in: teamIds } }, { $pull: { teams: { $in: teamIds } } })
      : Promise.resolve(),
    matchIds.length
      ? Tournament.updateMany(
          { matches: { $in: matchIds } },
          { $pull: { matches: { $in: matchIds } } },
        )
      : Promise.resolve(),
  ]);

  return {
    users: usersRes.deletedCount || 0,
    teams: teamsRes.deletedCount || 0,
    tournaments: tournamentsRes.deletedCount || 0,
    matches: matchesRes.deletedCount || 0,
    moments: momentsRes.deletedCount || 0,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const disconnect = await connectDatabase();
  try {
    const summary = await cleanupDemoData();
    console.info('Removed demo data:', summary);
  } finally {
    await disconnect();
  }
}
