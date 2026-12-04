export const dismissalTypes = [
  'bowled',
  'caught',
  'run out',
  'lbw',
  'stumped',
  'hit wicket',
  'retired',
  'obstructing the field',
];
export const extraTypes = ['wide', 'no-ball', 'bye', 'leg-bye'];
export const bowlerDismissals = ['bowled', 'caught', 'lbw', 'stumped', 'hit wicket'];
export const fielderDismissals = ['caught', 'run out', 'stumped'];
export const overText = (balls = 0, ballsPerOver = 6) => {
  const bpo = Math.max(1, Number(ballsPerOver) || 6);
  return Math.floor(balls / bpo) + '.' + (balls % bpo);
};

export class RulesError extends Error {}

function requireRule(condition, message) {
  if (!condition) throw new RulesError(message);
}

export function gameDefinition(match) {
  const asId = (value) => String(value?._id ?? value);
  const teamA = asId(match.teamA);
  const teamB = asId(match.teamB);
  const aWon = asId(match.toss?.wonBy) === teamA;
  const battingA = aWon === (match.toss?.decision === 'bat');
  return {
    teamA,
    teamB,
    firstBatting: match.toss?.wonBy ? (battingA ? teamA : teamB) : null,
    lineup: match.lineup,
    oversPerInnings: match.oversPerInnings,
    ballsPerOver: Number(match.ballsPerOver) || 6,
    playersPerSide: match.playersPerSide,
    maxOversPerBowler: match.maxOversPerBowler ?? Math.ceil(match.oversPerInnings / 5),
    singleBatting: Boolean(match.singleBatting),
  };
}

export function createGame(definition) {
  return {
    definition,
    innings: [],
    status: 'upcoming',
    interval: null,
    result: null,
    playerOfMatch: null,
  };
}

export function activeInnings(game) {
  return game.innings.at(-1);
}

export function teamPlayers(game, team) {
  return game.definition.lineup?.[game.definition.teamA === team ? 'teamA' : 'teamB'] || [];
}

export const currentBatting = (game) => teamPlayers(game, activeInnings(game)?.battingTeam);
export const currentFielding = (game) => teamPlayers(game, activeInnings(game)?.bowlingTeam);
export const displayName = (game, playerId) =>
  (game.definition.lineup &&
    [...(game.definition.lineup.teamA || []), ...(game.definition.lineup.teamB || [])].find(
      (player) => player.playerId === playerId,
    )?.name) ||
  'Player';

const playerOn = (players, id) => players.some((player) => player.playerId === id);
const runCount = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

export function eligibleBatters(game) {
  const innings = activeInnings(game);
  if (!innings || innings.ended) return [];
  return currentBatting(game).filter(({ playerId }) =>
    ['waiting', 'retired'].includes(innings.batting[playerId].status),
  );
}

function bowlerIsEligible(innings, playerId, replacing) {
  const bpo = Number(innings.ballsPerOver) || 6;
  const legalRemaining = innings.maxOvers * bpo - (innings.bowling[playerId]?.legalBalls || 0);
  const needed = Math.min(
    innings.limitOvers * bpo - innings.legalBalls,
    bpo - (innings.legalBalls % bpo),
  );
  return (
    legalRemaining >= needed &&
    !innings.previousOverBowlers.includes(playerId) &&
    (innings.needsBowler || !innings.overBowlers.includes(playerId)) &&
    (!replacing || playerId !== innings.bowler)
  );
}

export function eligibleBowlers(game, { replacing = false } = {}) {
  const innings = activeInnings(game);
  if (!innings || innings.ended) return [];
  const fielders = currentFielding(game);
  if (game.definition.singleBatting) {
    const others = fielders.filter(({ playerId }) => playerId !== innings.bowler);
    return others.length ? others : fielders;
  }
  return fielders.filter(({ playerId }) => bowlerIsEligible(innings, playerId, replacing));
}

function otherSide(definition, team) {
  return team === definition.teamA ? definition.teamB : definition.teamA;
}

export function nextInningsTeams(game) {
  const last = activeInnings(game);
  const battingTeam = last
    ? game.interval === 'tied'
      ? last.battingTeam
      : last.bowlingTeam
    : game.definition.firstBatting;
  return { battingTeam, bowlingTeam: otherSide(game.definition, battingTeam) };
}

function openInnings(game, action) {
  const first = action.type === 'start';
  requireRule(
    first ? game.status === 'upcoming' : game.status === 'innings-break',
    'An innings can’t start right now.',
  );
  const { definition } = game;
  const { battingTeam, bowlingTeam } = nextInningsTeams(game);
  const battingPlayers = teamPlayers(game, battingTeam);
  const bowlingPlayers = teamPlayers(game, bowlingTeam);
  requireRule(
    definition.firstBatting &&
      battingPlayers.length === definition.playersPerSide &&
      bowlingPlayers.length === definition.playersPerSide,
    'Finish the toss and lineups first.',
  );
  const singleBatting = Boolean(definition.singleBatting);
  const { striker, nonStriker, bowler, keeper } = first
    ? {
        striker: definition.lineup.opener,
        nonStriker: definition.lineup.nonStriker,
        bowler: definition.lineup.bowler,
        keeper: definition.lineup.keeper,
      }
    : action;
  if (singleBatting) {
    requireRule(playerOn(battingPlayers, striker), 'Choose an opening batter.');
    requireRule(playerOn(bowlingPlayers, bowler), 'Choose an opening bowler.');
  } else {
    requireRule(
      striker !== nonStriker && [striker, nonStriker].every((id) => playerOn(battingPlayers, id)),
      'Choose two different opening batters.',
    );
    requireRule(
      bowler !== keeper && [bowler, keeper].every((id) => playerOn(bowlingPlayers, id)),
      'Choose a bowler and a different wicketkeeper.',
    );
  }
  const index = game.innings.length;
  const isSuperOver = index >= 2;
  const chase = index % 2 === 1;
  const activeBatters = singleBatting ? [striker] : [striker, nonStriker];
  const batting = Object.fromEntries(
    battingPlayers.map(({ playerId }) => [
      playerId,
      {
        playerId,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        status: activeBatters.includes(playerId) ? 'batting' : 'waiting',
        dismissal: null,
      },
    ]),
  );
  const innings = {
    number: index + 1,
    battingTeam,
    bowlingTeam,
    isSuperOver,
    limitOvers: isSuperOver ? 1 : definition.oversPerInnings,
    maxOvers: isSuperOver ? 1 : definition.maxOversPerBowler,
    ballsPerOver: isSuperOver ? 6 : Number(definition.ballsPerOver) || 6,
    wicketLimit: singleBatting
      ? Math.min(isSuperOver ? 2 : definition.playersPerSide, definition.playersPerSide)
      : Math.min(isSuperOver ? 2 : 10, definition.playersPerSide - 1),
    target: chase ? activeInnings(game).runs + 1 : null,
    striker,
    nonStriker: singleBatting ? null : nonStriker,
    bowler,
    keeper: singleBatting ? null : keeper,
    batting,
    bowling: {},
    fielding: {},
    battingOrder: [...activeBatters],
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wide: 0, 'no-ball': 0, bye: 0, 'leg-bye': 0, penalty: 0 },
    freeHit: false,
    needsBowler: false,
    needsBatterEnd: null,
    previousOverBowlers: [],
    overBowlers: [],
    partnership: { runs: 0, balls: 0 },
    fallOfWickets: [],
    deliveries: [],
    overSummaries: [],
    ended: false,
  };
  game.innings.push(innings);
  game.status = 'live';
  game.interval = null;
  game.result = null;
}

function finish(game, result, status = 'completed') {
  game.status = status;
  game.interval = null;
  game.result = result;
}

function breakAfter(game, interval) {
  game.status = 'innings-break';
  game.interval = interval;
}

function closeInnings(game, reason) {
  const innings = activeInnings(game);
  innings.ended = true;
  innings.endReason = reason;
  const result = (type, winner = null, margin = null) => ({ type, winner, margin });
  if (!innings.target) {
    breakAfter(game, innings.isSuperOver ? 'super-chase' : 'innings');
    return;
  }
  if (innings.runs >= innings.target) {
    finish(
      game,
      innings.isSuperOver
        ? result('super-over', innings.battingTeam)
        : result('wickets', innings.battingTeam, innings.wicketLimit - innings.wickets),
    );
  } else if (innings.runs < innings.target - 1) {
    finish(
      game,
      innings.isSuperOver
        ? result('super-over', innings.bowlingTeam)
        : result('runs', innings.bowlingTeam, innings.target - 1 - innings.runs),
    );
  } else if (innings.isSuperOver) {
    finish(game, result('tie'));
  } else {
    game.result = result('tie');
    breakAfter(game, 'tied');
  }
}

function endIfNeeded(game) {
  const innings = activeInnings(game);
  const bpo = Number(innings.ballsPerOver) || 6;
  if (innings.target && innings.runs >= innings.target) closeInnings(game, 'target');
  else if (innings.wickets >= innings.wicketLimit) closeInnings(game, 'all-out');
  else if (innings.legalBalls >= innings.limitOvers * bpo) closeInnings(game, 'overs');
}

function advanceEnds(innings, singleBatting = false) {
  if (singleBatting || (!innings.nonStriker && !innings.needsBatterEnd)) return;
  [innings.striker, innings.nonStriker] = [innings.nonStriker, innings.striker];
  if (innings.needsBatterEnd)
    innings.needsBatterEnd = innings.needsBatterEnd === 'striker' ? 'nonStriker' : 'striker';
}

function sendBatter(innings, playerId) {
  const entry = innings.batting[playerId];
  requireRule(
    innings.needsBatterEnd && entry && ['waiting', 'retired'].includes(entry.status),
    'Choose a batter who’s eligible to come in.',
  );
  innings[innings.needsBatterEnd] = playerId;
  entry.status = 'batting';
  entry.dismissal = null;
  if (!innings.battingOrder.includes(playerId)) innings.battingOrder.push(playerId);
  innings.needsBatterEnd = null;
}

function leaveCrease(innings, playerId, dismissal, creditWicket) {
  const end = innings.striker === playerId ? 'striker' : 'nonStriker';
  innings[end] = null;
  innings.needsBatterEnd = end;
  const entry = innings.batting[playerId];
  entry.status = creditWicket ? 'out' : 'retired';
  entry.dismissal = dismissal;
  innings.partnership = { runs: 0, balls: 0 };
  if (creditWicket) {
    innings.wickets += 1;
    innings.fallOfWickets.push({
      playerId,
      score: innings.runs,
      wicket: innings.wickets,
      legalBalls: innings.legalBalls,
      dismissal,
    });
  }
}

function ensureBowling(innings) {
  return (innings.bowling[innings.bowler] ||= {
    playerId: innings.bowler,
    legalBalls: 0,
    deliveries: 0,
    runs: 0,
    wickets: 0,
    maidens: 0,
  });
}

function resolveRuns(action) {
  const runsOffBat = action.runsOffBat ?? 0;
  const kind = action.extraType || null;
  const illegal = kind === 'wide' || kind === 'no-ball';
  const extraRuns = action.extraRuns ?? (illegal ? 1 : 0);
  const noBallRunning = action.noBallRunsAs;
  requireRule(
    runCount(runsOffBat, 0, 6) && runCount(extraRuns, illegal ? 1 : 0, illegal ? 7 : 6),
    'Enter valid runs for the delivery.',
  );
  requireRule(!kind ? extraRuns === 0 : extraTypes.includes(kind), 'Choose a valid extra.');
  requireRule(
    !kind || kind === 'no-ball' || runsOffBat === 0,
    'Bat runs can’t be added to this extra.',
  );
  requireRule(!kind || illegal || extraRuns > 0, 'Enter runs for the bye or leg bye.');
  requireRule(
    !noBallRunning ||
      (kind === 'no-ball' && ['bye', 'leg-bye'].includes(noBallRunning) && runsOffBat === 0),
    'Choose either bat runs or byes on a no-ball.',
  );
  requireRule(
    kind !== 'no-ball' || !runsOffBat || extraRuns === 1,
    'A no-ball can have bat runs or extra runs on top.',
  );
  const running = runsOffBat + extraRuns - Number(illegal);
  const charged =
    runsOffBat +
    (kind === 'wide' ? extraRuns : kind === 'no-ball' ? (noBallRunning ? 1 : extraRuns) : 0);
  return { runsOffBat, kind, legal: !illegal, extraRuns, running, charged, noBallRunning };
}

function resolveDismissal(game, innings, action, runs) {
  const type = action.dismissalType;
  if (!type) {
    requireRule(
      !action.dismissedPlayerId && !action.fielderId && !action.nextBatterId && !action.crossed,
      'Choose a dismissal type first.',
    );
    return null;
  }
  requireRule(
    dismissalTypes.includes(type) && type !== 'retired',
    'Use Retire batter to record a retirement.',
  );
  if (game.definition.singleBatting) {
    requireRule(type !== 'stumped', 'Stumping isn’t used in single batting.');
    requireRule(!action.crossed, 'Crossing ends isn’t used in single batting.');
  }
  if (innings.freeHit || runs.kind === 'no-ball') {
    requireRule(
      ['run out', 'obstructing the field'].includes(type),
      'Only a run out or obstructing the field can be recorded on this delivery.',
    );
  }
  if (runs.kind === 'wide') {
    requireRule(
      ['stumped', 'hit wicket', 'run out', 'obstructing the field'].includes(type),
      'That dismissal isn’t possible on a wide.',
    );
  }
  const dismissed = action.dismissedPlayerId || innings.striker;
  requireRule(
    dismissed === innings.striker ||
      (!game.definition.singleBatting &&
        ['run out', 'obstructing the field'].includes(type) &&
        dismissed === innings.nonStriker),
    'Choose a batter at the crease.',
  );
  let fielderId = action.fielderId;
  if (type === 'stumped') {
    requireRule(
      !fielderId || fielderId === innings.keeper,
      'Only the active wicketkeeper can complete a stumping.',
    );
    fielderId ||= innings.keeper;
  }
  if (fielderDismissals.includes(type))
    requireRule(
      playerOn(currentFielding(game), fielderId),
      'Choose a fielder from the fielding team.',
    );
  else requireRule(!fielderId, 'Leave the fielder empty for this dismissal.');
  if (!['run out', 'obstructing the field'].includes(type))
    requireRule(runs.running === 0, 'Remove extra running or bat runs for this dismissal.');
  requireRule(!action.crossed || type === 'run out', 'Crossed ends only changes a run out.');
  return {
    type,
    dismissedPlayerId: dismissed,
    fielderId: fielderId || null,
    bowlerId: innings.bowler,
  };
}

export function deliveryChip(event) {
  if (event.dismissalType) return 'W';
  if (event.extraType === 'wide' || event.extraType === 'no-ball') {
    const base = event.extraType === 'wide' ? 'Wd' : 'Nb';
    const extra = event.extraRuns + event.runsOffBat - 1;
    return base + (extra ? '+' + extra : '');
  }
  if (event.extraType) return (event.extraType === 'bye' ? 'B' : 'Lb') + event.extraRuns;
  return event.runsOffBat ? String(event.runsOffBat) : '·';
}

function commentary(game, event) {
  const pair = displayName(game, event.bowlerId) + ' to ' + displayName(game, event.batterId);
  const calls = [];
  if (event.extraType) {
    const label = { wide: 'wide', 'no-ball': 'no-ball', bye: 'bye', 'leg-bye': 'leg bye' }[
      event.extraType
    ];
    calls.push(
      event.extraRuns > 1
        ? event.extraRuns + ' ' + (label === 'bye' ? 'byes' : label + ' runs')
        : label,
    );
  }
  if (event.runsOffBat)
    calls.push(
      event.runsOffBat === 4
        ? 'FOUR'
        : event.runsOffBat === 6
          ? 'SIX'
          : event.runsOffBat + (event.runsOffBat === 1 ? ' run' : ' runs'),
    );
  if (event.dismissalType)
    calls.push(
      'WICKET! ' + displayName(game, event.dismissedPlayerId) + ', ' + event.dismissalType,
    );
  if (!calls.length) calls.push('no run');
  return pair + ', ' + calls.join(', ') + '.' + (event.note ? ' ' + event.note : '');
}

function ball(game, innings, action, eventId) {
  requireRule(!innings.needsBatterEnd, 'Choose the incoming batter first.');
  requireRule(!innings.needsBowler, 'Choose a new bowler for this over.');
  const singleBatting = Boolean(game.definition.singleBatting);
  const figures = ensureBowling(innings);
  const runs = resolveRuns(action);
  const bpo = Number(innings.ballsPerOver) || 6;
  requireRule(
    singleBatting || !runs.legal || figures.legalBalls < innings.maxOvers * bpo,
    'This bowler has reached their over limit.',
  );
  const dismissal = resolveDismissal(game, innings, action, runs);
  const batter = innings.batting[innings.striker];
  const over = Math.floor(innings.legalBalls / bpo);
  const ballInOver = (innings.legalBalls % bpo) + 1;
  const delivery = {
    id: eventId || innings.number + ':' + (innings.deliveries.length + 1),
    inningsNumber: innings.number,
    overNumber: over,
    ballInOver,
    legal: runs.legal,
    batterId: innings.striker,
    nonStrikerId: innings.nonStriker,
    bowlerId: innings.bowler,
    keeperId: innings.keeper,
    runsOffBat: runs.runsOffBat,
    extraType: runs.kind,
    extraRuns: runs.extraRuns,
    noBallRunsAs: runs.noBallRunning,
    runs: runs.runsOffBat + runs.extraRuns,
    bowlerRuns: runs.charged,
    isFreeHit: innings.freeHit,
    isWicket: Boolean(dismissal),
    dismissalType: dismissal?.type || null,
    dismissedPlayerId: dismissal?.dismissedPlayerId || null,
    fielderId: dismissal?.fielderId || null,
    nextBatterId: action.nextBatterId || null,
    note: action.note || '',
    crossed: Boolean(action.crossed),
  };
  delivery.chip = deliveryChip(delivery);
  delivery.commentary = commentary(game, delivery);
  innings.deliveries.push(delivery);
  innings.overBowlers = [...new Set([...innings.overBowlers, innings.bowler])];
  figures.deliveries += 1;
  figures.runs += runs.charged;
  if (runs.kind !== 'wide') batter.balls += 1;
  batter.runs += runs.runsOffBat;
  batter.fours += Number(runs.runsOffBat === 4);
  batter.sixes += Number(runs.runsOffBat === 6);
  if (runs.kind) {
    innings.extras[runs.kind] += runs.noBallRunning ? 1 : runs.extraRuns;
    if (runs.noBallRunning) innings.extras[runs.noBallRunning] += runs.extraRuns - 1;
  }
  innings.runs += delivery.runs;
  innings.partnership.runs += delivery.runs;
  if (runs.legal) {
    innings.legalBalls += 1;
    innings.partnership.balls += 1;
    figures.legalBalls += 1;
    innings.freeHit = false;
  }
  if (runs.kind === 'no-ball') innings.freeHit = true;
  if ((runs.running + Number(Boolean(action.crossed))) % 2) advanceEnds(innings, singleBatting);
  if (dismissal) {
    if (bowlerDismissals.includes(dismissal.type)) figures.wickets += 1;
    if (dismissal.fielderId) {
      const fielding = (innings.fielding[dismissal.fielderId] ||= {
        catches: 0,
        stumpings: 0,
        runOuts: 0,
      });
      if (dismissal.type === 'caught') fielding.catches += 1;
      if (dismissal.type === 'stumped') fielding.stumpings += 1;
      if (dismissal.type === 'run out') fielding.runOuts += 1;
    }
    leaveCrease(innings, dismissal.dismissedPlayerId, dismissal, true);
  }
  endIfNeeded(game);
  if (action.nextBatterId) {
    requireRule(Boolean(dismissal), 'A new batter can only enter after a dismissal.');
    if (!innings.ended) sendBatter(innings, action.nextBatterId);
  }
  if (singleBatting && dismissal && !innings.ended) innings.needsBowler = true;
  if (runs.legal && innings.legalBalls % bpo === 0) {
    const balls = innings.deliveries.filter((item) => item.overNumber === over);
    const maiden = innings.overBowlers.length === 1 && balls.every((item) => item.bowlerRuns === 0);
    if (maiden) figures.maidens += 1;
    innings.overSummaries.push({
      over: over + 1,
      runs: balls.reduce((total, item) => total + item.runs, 0),
      chips: balls.map((item) => item.chip),
      maiden,
    });
    innings.previousOverBowlers = innings.overBowlers;
    innings.overBowlers = [];
    if (!innings.ended) {
      advanceEnds(innings, singleBatting);
      innings.needsBowler = true;
    }
  }
  return delivery;
}

function changeBowler(game, innings, action) {
  const playerId = action.playerId;
  requireRule(
    innings.needsBowler || action.midOver === true,
    'Wait for the over to finish or record a mid-over replacement.',
  );
  requireRule(
    eligibleBowlers(game, { replacing: !innings.needsBowler }).some(
      (player) => player.playerId === playerId,
    ),
    'Choose an eligible bowler who didn’t bowl in the previous over and has enough balls left.',
  );
  if (playerId === innings.keeper && !game.definition.singleBatting)
    innings.keeper = innings.bowler;
  innings.bowler = playerId;
  innings.needsBowler = false;
}

function retire(game, innings, action) {
  const playerId = action.playerId;
  requireRule(
    !innings.needsBatterEnd && (playerId === innings.striker || playerId === innings.nonStriker),
    'Choose a batter at the crease.',
  );
  const out = Boolean(action.retiredOut);
  leaveCrease(
    innings,
    playerId,
    { type: out ? 'retired' : 'retired hurt', dismissedPlayerId: playerId },
    out,
  );
  endIfNeeded(game);
  if (game.definition.singleBatting && out && !innings.ended) innings.needsBowler = true;
  if (!innings.ended && action.nextBatterId) {
    requireRule(
      action.nextBatterId !== playerId,
      'Choose a different player to replace the retiring batter.',
    );
    sendBatter(innings, action.nextBatterId);
  }
  if (!innings.ended && eligibleBatters(game).every((player) => player.playerId === playerId)) {
    closeInnings(game, 'no-batters');
  }
}

function apply(game, action, eventId) {
  const type = action.type;
  if (type === 'start' || type === 'open-innings') return openInnings(game, action);
  if (type === 'end-match') {
    requireRule(
      !['completed', 'abandoned'].includes(game.status),
      'The match has already finished.',
    );
    requireRule(
      ['no-result', 'abandoned'].includes(action.resultType) && action.reason?.trim(),
      'Choose a result and enter a reason.',
    );
    const innings = activeInnings(game);
    if (innings && !innings.ended) {
      innings.ended = true;
      innings.endReason = action.resultType;
    }
    return finish(
      game,
      { type: action.resultType, winner: null, margin: null, reason: action.reason },
      action.resultType === 'abandoned' ? 'abandoned' : 'completed',
    );
  }
  if (type === 'accept-tie') {
    requireRule(game.interval === 'tied', 'You can only record a tie when the scores are level.');
    return finish(game, game.result);
  }
  if (type === 'award') {
    requireRule(
      game.status === 'completed' && game.result?.type !== 'no-result',
      'The award can be chosen after a completed result.',
    );
    requireRule(
      action.playerId === null ||
        [game.definition.teamA, game.definition.teamB].some((team) =>
          playerOn(teamPlayers(game, team), action.playerId),
        ),
      'Choose a player who took part in the match.',
    );
    game.playerOfMatch = action.playerId;
    return;
  }

  const innings = activeInnings(game);
  requireRule(
    game.status === 'live' && innings && !innings.ended,
    'There’s no active innings to score.',
  );
  switch (type) {
    case 'ball':
      return ball(game, innings, action, eventId);
    case 'swap-strike':
      requireRule(!game.definition.singleBatting, 'Strike rotation isn’t used in single batting.');
      requireRule(!innings.needsBatterEnd, 'Choose the incoming batter before swapping ends.');
      return advanceEnds(innings);
    case 'change-bowler':
      return changeBowler(game, innings, action);
    case 'change-keeper':
      requireRule(!game.definition.singleBatting, 'Wicketkeeper isn’t used in single batting.');
      requireRule(
        action.playerId !== innings.bowler && playerOn(currentFielding(game), action.playerId),
        'Choose a wicketkeeper who isn’t currently bowling.',
      );
      innings.keeper = action.playerId;
      return;
    case 'next-batter':
      return sendBatter(innings, action.playerId);
    case 'retire':
      return retire(game, innings, action);
    case 'penalty':
      requireRule(runCount(action.runs, 1, 20), 'Enter between 1 and 20 penalty runs.');
      innings.extras.penalty += action.runs;
      innings.runs += action.runs;
      innings.partnership.runs += action.runs;
      return endIfNeeded(game);
    case 'end-innings':
      return closeInnings(game, 'declared');
    default:
      throw new RulesError('Choose a recognised scoring action.');
  }
}

export function applyAction(previous, action, eventId) {
  // The definition is shared read-only. Cloning the scoring state keeps the reducer pure.
  const { definition, ...state } = previous;
  const next = { ...structuredClone(state), definition };
  const delivery = apply(next, action, eventId);
  return { game: next, delivery };
}

export function effectiveEvents(history) {
  const removed = new Set();
  const edits = new Map();
  for (const entry of history) {
    if (entry.action.type === 'undo') entry.action.removeIds.forEach((id) => removed.add(id));
    if (entry.action.type === 'edit') edits.set(entry.action.targetId, entry.action.ball);
  }
  return history
    .filter((entry) => !['undo', 'edit'].includes(entry.action.type) && !removed.has(entry.id))
    .map((entry) => (edits.has(entry.id) ? { ...entry, action: edits.get(entry.id) } : entry));
}

export function replayGame(definition, history) {
  const game = createGame(definition);
  for (const event of effectiveEvents(history)) apply(game, event.action, event.id);
  return game;
}

export function prepareUndo(history, game) {
  const events = effectiveEvents(history);
  const number = activeInnings(game)?.number;
  const index = events.findLastIndex(
    (entry) => entry.inningsNumber === number && entry.action.type === 'ball',
  );
  requireRule(index !== -1, 'There’s no delivery to undo in this innings.');
  return {
    action: { type: 'undo', removeIds: events.slice(index).map((entry) => entry.id) },
    undone: events[index].action,
    targetId: events[index].id,
  };
}

export function scoringSnapshot(game) {
  const { innings, status, result, playerOfMatch } = game;
  return {
    status,
    result,
    playerOfMatch,
    innings: innings.map(
      ({
        number,
        battingTeam,
        runs,
        wickets,
        legalBalls,
        ballsPerOver,
        target,
        extras,
        isSuperOver,
        ended,
        endReason,
      }) => ({
        number,
        battingTeam,
        runs,
        wickets,
        legalBalls,
        ballsPerOver: Number(ballsPerOver) || 6,
        target,
        extras,
        isSuperOver,
        ended,
        endReason,
      }),
    ),
  };
}

export function runRates(innings) {
  const bpo = Number(innings?.ballsPerOver) || 6;
  const remaining = Math.max(0, innings.limitOvers * bpo - innings.legalBalls);
  const needed = innings.target ? Math.max(0, innings.target - innings.runs) : null;
  return {
    current: innings.legalBalls ? (bpo * innings.runs) / innings.legalBalls : 0,
    required: needed === null ? null : remaining ? (bpo * needed) / remaining : null,
    remaining,
    needed,
  };
}
