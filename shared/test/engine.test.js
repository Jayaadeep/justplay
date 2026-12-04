import { describe, expect, it } from 'vitest';
import {
  activeInnings,
  applyAction,
  createGame,
  eligibleBatters,
  eligibleBowlers,
  nextInningsTeams,
  overText,
  prepareUndo,
  replayGame,
  RulesError,
  runRates,
} from '../src/engine.js';

const squad = (prefix) =>
  Array.from({ length: 5 }, (_, index) => ({
    playerId: prefix + (index + 1),
    name: prefix.toUpperCase() + (index + 1),
  }));
const definition = {
  teamA: 'A',
  teamB: 'B',
  firstBatting: 'A',
  playersPerSide: 5,
  oversPerInnings: 2,
  maxOversPerBowler: 1,
  lineup: {
    teamA: squad('a'),
    teamB: squad('b'),
    opener: 'a1',
    nonStriker: 'a2',
    bowler: 'b1',
    keeper: 'b2',
  },
};
const start = (options = {}) =>
  applyAction(createGame({ ...definition, ...options }), { type: 'start' }).game;
const next = (state, action) => applyAction(state, action).game;
const dot = { type: 'ball', runsOffBat: 0 };
const hit = (state, value = 0) => next(state, { type: 'ball', runsOffBat: value });
const delivery = (state, rest) => applyAction(state, { type: 'ball', ...rest });
const fill = (state, values) => values.reduce(hit, state);
const open = (state, prefix = 'b', other = 'a') =>
  next(state, {
    type: 'open-innings',
    striker: prefix + '1',
    nonStriker: prefix + '2',
    bowler: other + '1',
    keeper: other + '2',
  });

describe('strike and over rules', () => {
  it('rotates on odd runs and at the end of an over without mutating prior state', () => {
    const previous = start();
    const single = hit(previous, 1);
    expect(activeInnings(previous).runs).toBe(0);
    expect(activeInnings(single).striker).toBe('a2');
    const game = fill(single, [0, 2, 0, 4, 0]);
    expect(activeInnings(game)).toMatchObject({
      runs: 7,
      legalBalls: 6,
      striker: 'a1',
      needsBowler: true,
    });
    expect(activeInnings(game).bowling.b1).toMatchObject({ runs: 7, legalBalls: 6, maidens: 0 });
    expect(eligibleBowlers(game).some((item) => item.playerId === 'b1')).toBe(false);
    expect(() => hit(game)).toThrow('Choose a new bowler');
    expect(() => next(game, { type: 'change-bowler', playerId: 'b1' })).toThrow(RulesError);
    const secondOver = next(game, { type: 'change-bowler', playerId: 'b2' });
    expect(activeInnings(secondOver)).toMatchObject({ bowler: 'b2', keeper: 'b1' });
    expect(fill(secondOver, [0, 0, 0, 0, 0, 0]).interval).toBe('innings');
  });

  it('forbids a bowler from exceeding their maximum or bowling in consecutive overs', () => {
    const game = start({ oversPerInnings: 3 });
    const first = fill(game, [0, 0, 0, 0, 0, 0]);
    const second = fill(next(first, { type: 'change-bowler', playerId: 'b2' }), [0, 0, 0, 0, 0, 0]);
    expect(eligibleBowlers(second).map((item) => item.playerId)).toEqual(['b3', 'b4', 'b5']);
  });

  it('credits a maiden when only byes were scored and supports a mid-over replacement', () => {
    const game = start();
    const bye = delivery(game, { extraType: 'bye', extraRuns: 2 }).game;
    const maiden = fill(bye, [0, 0, 0, 0, 0]);
    expect(activeInnings(maiden).bowling.b1.maidens).toBe(1);
    const swapped = next(bye, { type: 'change-bowler', playerId: 'b2', midOver: true });
    const split = fill(swapped, [0, 0, 0, 0, 0]);
    expect(activeInnings(split).overSummaries[0]).toMatchObject({ runs: 2, maiden: false });
    expect(eligibleBowlers(split).map((item) => item.playerId)).toEqual(['b3', 'b4', 'b5']);
  });
});

describe('extras, wickets and free hits', () => {
  it('awards wide plus four and no-ball plus six without advancing the over', () => {
    const wide = delivery(start(), { extraType: 'wide', extraRuns: 5 });
    expect(wide.delivery).toMatchObject({ chip: 'Wd+4', legal: false, ballInOver: 1 });
    expect(activeInnings(wide.game)).toMatchObject({ runs: 5, striker: 'a1', legalBalls: 0 });
    const noBall = delivery(wide.game, { extraType: 'no-ball', runsOffBat: 6, extraRuns: 1 });
    const innings = activeInnings(noBall.game);
    expect(innings).toMatchObject({ runs: 12, legalBalls: 0, freeHit: true });
    expect(innings.batting.a1).toMatchObject({ balls: 1, sixes: 1, runs: 6 });
    expect(innings.bowling.b1.runs).toBe(12);
    expect(innings.extras).toMatchObject({ wide: 5, 'no-ball': 1 });
  });

  it('splits no-ball and leg-bye runs and rotates on the completed run only', () => {
    const game = delivery(start(), {
      extraType: 'no-ball',
      noBallRunsAs: 'leg-bye',
      extraRuns: 2,
    }).game;
    expect(activeInnings(game)).toMatchObject({
      striker: 'a2',
      runs: 2,
      extras: { 'no-ball': 1, 'leg-bye': 1 },
    });
    expect(activeInnings(game).bowling.b1.runs).toBe(1);
    const legBye = delivery(game, { extraType: 'leg-bye', extraRuns: 2 });
    expect(legBye.delivery).toMatchObject({ isFreeHit: true, legal: true, chip: 'Lb2' });
    expect(activeInnings(legBye.game).freeHit).toBe(false);
  });

  it('carries the free hit over a wide, rejects bowled, and accepts run out', () => {
    const game = delivery(start(), { extraType: 'no-ball' }).game;
    const wide = delivery(game, { extraType: 'wide' });
    expect(wide.delivery.isFreeHit).toBe(true);
    expect(activeInnings(wide.game).freeHit).toBe(true);
    expect(() => delivery(wide.game, { dismissalType: 'bowled' })).toThrow('Only a run out');
    const out = delivery(wide.game, {
      dismissalType: 'run out',
      dismissedPlayerId: 'a2',
      fielderId: 'b3',
      nextBatterId: 'a3',
    });
    expect(out.delivery).toMatchObject({ isWicket: true, isFreeHit: true });
    expect(activeInnings(out.game)).toMatchObject({ nonStriker: 'a3', wickets: 1, freeHit: false });
    expect(activeInnings(out.game).bowling.b1.wickets).toBe(0);
  });

  it('applies completed runs, crossing and the end-of-over swap to a run out', () => {
    const before = fill(start(), [0, 0, 0, 0, 0]);
    const out = delivery(before, {
      dismissalType: 'run out',
      dismissedPlayerId: 'a2',
      fielderId: 'b3',
      runsOffBat: 1,
      crossed: true,
    });
    expect(activeInnings(out.game)).toMatchObject({
      striker: null,
      nonStriker: 'a1',
      needsBatterEnd: 'striker',
      needsBowler: true,
      wickets: 1,
      runs: 1,
    });
    const resumed = next(out.game, { type: 'next-batter', playerId: 'a3' });
    expect(activeInnings(resumed).striker).toBe('a3');
  });

  it('credits catches, bowling wickets, stumping and fall-of-wicket figures', () => {
    const catchBall = delivery(start(), {
      dismissalType: 'caught',
      fielderId: 'b4',
      nextBatterId: 'a3',
    });
    expect(catchBall.delivery.commentary).toContain('WICKET! A1, caught');
    const stumped = delivery(catchBall.game, {
      dismissalType: 'stumped',
      extraType: 'wide',
      nextBatterId: 'a4',
    });
    const innings = activeInnings(stumped.game);
    expect(innings.bowling.b1.wickets).toBe(2);
    expect(innings.fielding).toEqual({
      b4: { catches: 1, stumpings: 0, runOuts: 0 },
      b2: { catches: 0, stumpings: 1, runOuts: 0 },
    });
    expect(innings.fallOfWickets.map((wicket) => wicket.score)).toEqual([0, 1]);
    expect(innings.legalBalls).toBe(1);
  });

  it('retains a retired-hurt batter’s runs and lets them return', () => {
    const game = hit(start(), 4);
    const retired = next(game, { type: 'retire', playerId: 'a1', nextBatterId: 'a3' });
    expect(eligibleBatters(retired).map((player) => player.playerId)).toContain('a1');
    expect(activeInnings(retired)).toMatchObject({ wickets: 0, striker: 'a3' });
    const returned = delivery(retired, { dismissalType: 'bowled', nextBatterId: 'a1' });
    expect(activeInnings(returned.game).batting.a1).toMatchObject({
      runs: 4,
      status: 'batting',
      dismissal: null,
    });
  });
});

describe('innings, outcomes and corrections', () => {
  it('uses three possible endings and calculates both win margins', () => {
    const first = fill(start({ oversPerInnings: 1 }), [4, 0, 0, 0, 0, 0]);
    const chase = open(first);
    expect(runRates(activeInnings(chase))).toMatchObject({ remaining: 6, needed: 5, required: 5 });
    expect(hit(chase, 6).result).toMatchObject({ type: 'wickets', winner: 'B', margin: 4 });
    const short = fill(chase, [1, 0, 0, 0, 0, 0]);
    expect(short.result).toMatchObject({ type: 'runs', winner: 'A', margin: 3 });
    expect(activeInnings(short).endReason).toBe('overs');
    let allOut = chase;
    for (const replacement of ['b3', 'b4', 'b5', null]) {
      allOut = delivery(allOut, {
        dismissalType: 'bowled',
        nextBatterId: replacement || undefined,
      }).game;
    }
    expect(activeInnings(allOut).endReason).toBe('all-out');
  });

  it('supports a tied regulation game, a complete Super Over and a manual no result', () => {
    const first = next(hit(start(), 1), { type: 'end-innings' });
    const tied = next(hit(open(first), 1), { type: 'end-innings' });
    expect(tied.interval).toBe('tied');
    expect(next(tied, { type: 'accept-tie' })).toMatchObject({
      status: 'completed',
      result: { type: 'tie' },
    });
    expect(nextInningsTeams(tied)).toEqual({ battingTeam: 'B', bowlingTeam: 'A' });
    const third = open(tied);
    expect(activeInnings(third)).toMatchObject({ limitOvers: 1, isSuperOver: true });
    const pen = next(third, { type: 'penalty', runs: 5 });
    expect(activeInnings(pen)).toMatchObject({ runs: 5, legalBalls: 0, extras: { penalty: 5 } });
    const fourth = open(next(pen, { type: 'end-innings' }), 'a', 'b');
    expect(hit(fourth, 6).result).toMatchObject({ type: 'super-over', winner: 'A' });
    const ended = next(first, { type: 'end-match', resultType: 'no-result', reason: 'Rain' });
    expect(ended.result).toMatchObject({ type: 'no-result', reason: 'Rain' });
  });

  it('replays an edit with changed strike and removes the whole tail on undo', () => {
    const log = [
      { id: 'start', inningsNumber: 1, action: { type: 'start' } },
      { id: 'one', inningsNumber: 1, action: { ...dot, runsOffBat: 1 } },
      { id: 'two', inningsNumber: 1, action: { ...dot, runsOffBat: 4 } },
      { id: 'manual', inningsNumber: 1, action: { type: 'swap-strike' } },
    ];
    const original = replayGame(definition, log);
    expect(activeInnings(original).batting.a2.runs).toBe(4);
    log.push({
      id: 'edit',
      inningsNumber: 1,
      action: { type: 'edit', targetId: 'one', ball: { ...dot, runsOffBat: 2 } },
    });
    const edited = replayGame(definition, log);
    expect(activeInnings(edited).batting.a1.runs).toBe(6);
    const undo = prepareUndo(log, edited);
    expect(undo.action.removeIds).toEqual(['two', 'manual']);
    log.push({ id: 'undo', inningsNumber: 1, action: undo.action });
    expect(activeInnings(replayGame(definition, log))).toMatchObject({
      runs: 2,
      legalBalls: 1,
      striker: 'a1',
    });
    const again = prepareUndo(log, replayGame(definition, log));
    log.push({ id: 'undo-again', inningsNumber: 1, action: again.action });
    expect(activeInnings(replayGame(definition, log)).runs).toBe(0);
  });
});

describe('single batting mode', () => {
  const singleDef = {
    teamA: 'A',
    teamB: 'B',
    firstBatting: 'A',
    playersPerSide: 4,
    oversPerInnings: 3,
    maxOversPerBowler: 1,
    singleBatting: true,
    lineup: {
      teamA: squad('a').slice(0, 4),
      teamB: squad('b').slice(0, 4),
      opener: 'a1',
      bowler: 'b1',
    },
  };

  it('keeps one batter on strike across runs and overs, changes bowler after one over and on wicket, and removes keeping', () => {
    const started = applyAction(createGame(singleDef), { type: 'start' }).game;
    expect(activeInnings(started)).toMatchObject({
      striker: 'a1',
      nonStriker: null,
      keeper: null,
      wicketLimit: 4,
    });
    expect(() => next(started, { type: 'swap-strike' })).toThrow(RulesError);
    expect(() => next(started, { type: 'change-keeper', playerId: 'b2' })).toThrow(RulesError);
    expect(() => delivery(started, { dismissalType: 'stumped' })).toThrow('Stumping isn’t used');

    const overOne = fill(started, [1, 2, 3, 4, 6, 1]);
    expect(activeInnings(overOne)).toMatchObject({
      striker: 'a1',
      nonStriker: null,
      bowler: 'b1',
      needsBowler: true,
      legalBalls: 6,
      runs: 17,
    });
    expect(eligibleBowlers(overOne).map((p) => p.playerId)).toEqual(['b2', 'b3', 'b4']);
    expect(() => hit(overOne, 1)).toThrow('Choose a new bowler');

    const overTwoStart = hit(next(overOne, { type: 'change-bowler', playerId: 'b2' }), 1);
    expect(activeInnings(overTwoStart)).toMatchObject({
      striker: 'a1',
      bowler: 'b2',
      needsBowler: false,
      legalBalls: 7,
      runs: 18,
    });
    expect(activeInnings(overTwoStart).batting.a1).toMatchObject({
      runs: 18,
      balls: 7,
      fours: 1,
      sixes: 1,
    });

    const out = delivery(overTwoStart, { dismissalType: 'bowled', nextBatterId: 'a2' }).game;
    expect(activeInnings(out)).toMatchObject({
      striker: 'a2',
      needsBatterEnd: null,
      needsBowler: true,
      wickets: 1,
    });
    expect(eligibleBowlers(out).map((p) => p.playerId)).toEqual(['b1', 'b3', 'b4']);

    let resumed = next(out, { type: 'change-bowler', playerId: 'b3' });
    resumed = delivery(resumed, {
      dismissalType: 'caught',
      fielderId: 'b4',
      nextBatterId: 'a3',
    }).game;
    resumed = next(resumed, { type: 'change-bowler', playerId: 'b4' });
    resumed = delivery(resumed, { dismissalType: 'bowled', nextBatterId: 'a4' }).game;
    resumed = next(resumed, { type: 'change-bowler', playerId: 'b1' });
    const allOut = delivery(resumed, { dismissalType: 'bowled' }).game;
    expect(activeInnings(allOut)).toMatchObject({ wickets: 4, ended: true, endReason: 'all-out' });

    const second = next(allOut, { type: 'open-innings', striker: 'b1', bowler: 'a1' });
    expect(activeInnings(second)).toMatchObject({
      striker: 'b1',
      nonStriker: null,
      bowler: 'a1',
      keeper: null,
      target: 19,
    });
  });

  it('supports custom ballsPerOver (4 and 8 balls) for overs, strike rotation, limits, maidens, and run rates', () => {
    expect(overText(9, 8)).toBe('1.1');
    expect(overText(5, 4)).toBe('1.1');

    const box = start({ ballsPerOver: 8, oversPerInnings: 2, maxOversPerBowler: 1 });
    // After 6 balls, over is NOT complete yet (stays at 0.6, same bowler)
    const afterSix = fill(box, [0, 0, 0, 0, 0, 0]);
    expect(activeInnings(afterSix)).toMatchObject({
      legalBalls: 6,
      needsBowler: false,
      striker: 'a1',
    });
    expect(overText(activeInnings(afterSix).legalBalls, 8)).toBe('0.6');
    // After 8 balls, over ends -> maiden credited, strike rotates, needs new bowler
    const afterEight = fill(afterSix, [0, 0]);
    expect(activeInnings(afterEight)).toMatchObject({
      legalBalls: 8,
      needsBowler: true,
      striker: 'a2',
      overSummaries: [{ over: 1, runs: 0, maiden: true }],
    });
    expect(activeInnings(afterEight).bowling.b1.maidens).toBe(1);
    expect(() => hit(afterEight)).toThrow('Choose a new bowler');
    // Bowler b1 hit 1-over limit (8 legal balls) and cannot bowl in over 2
    expect(eligibleBowlers(afterEight).some((p) => p.playerId === 'b1')).toBe(false);

    const overTwo = fill(
      next(afterEight, { type: 'change-bowler', playerId: 'b2' }),
      [2, 2, 2, 2, 2, 2, 2, 2],
    );
    expect(overTwo.status).toBe('innings-break');
    const chase8 = open(overTwo);
    expect(runRates(activeInnings(chase8))).toMatchObject({
      remaining: 16,
      needed: 17,
    });
  });
});
