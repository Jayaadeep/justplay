import { useState } from 'react';
import { Plus } from 'lucide-react';
import {
  currentBatting,
  dismissalTypes,
  displayName,
  eligibleBatters,
  extraTypes,
  fielderDismissals,
  teamPlayers,
} from '@just-play/cricket';
import { Button, Chip, Field, SelectField, Toggle } from '@/components/ui';
import { extras, PlayerSelect, RunChips } from '@/components/scoring/scoringHelpers';

export default function WicketSheet({ game, innings, mode, ball, onConfirm }) {
  const batterSide = teamPlayers(game, innings.battingTeam);
  const fieldSide = teamPlayers(game, innings.bowlingTeam);
  const [type, setType] = useState(ball?.dismissalType || '');
  const [kind, setKind] = useState(ball?.extraType || '');
  const [batRuns, setBatRuns] = useState(ball?.runsOffBat || 0);
  const illegal = kind === 'wide' || kind === 'no-ball';
  const [extra, setExtra] = useState(ball?.extraRuns ? ball.extraRuns - Number(illegal) : 0);
  const [noBallAs, setNoBallAs] = useState(ball?.noBallRunsAs || '');
  const [fielder, setFielder] = useState(ball?.fielderId || '');
  const [out, setOut] = useState(ball?.dismissedPlayerId || innings.striker || '');
  const [next, setNext] = useState(ball?.nextBatterId || '');
  const [crossed, setCrossed] = useState(ball?.crossed || false);
  const [note, setNote] = useState(ball?.note || '');
  const singleBatting = Boolean(game.definition.singleBatting);
  const crease = ball
    ? singleBatting
      ? [ball.batterId]
      : [ball.batterId, ball.nonStrikerId]
    : singleBatting
      ? [innings.striker]
      : [innings.striker, innings.nonStriker];
  const replacements = ball
    ? batterSide.filter((player) => !crease.includes(player.playerId))
    : eligibleBatters(game);
  const types = dismissalTypes.filter(
    (item) =>
      (mode === 'wicket' || item !== 'retired') &&
      (!singleBatting || item !== 'stumped') &&
      (!(ball?.isFreeHit || (!ball && innings.freeHit) || kind === 'no-ball') ||
        ['run out', 'obstructing the field', 'retired'].includes(item)) &&
      (kind !== 'wide' ||
        ['stumped', 'hit wicket', 'run out', 'obstructing the field', 'retired'].includes(item)),
  );
  const choice = types.includes(type) ? type : '';
  const needsFielder = fielderDismissals.includes(choice) && choice !== 'stumped';
  const chooseOut = ['run out', 'obstructing the field', 'retired'].includes(choice);
  const previousNext = ball?.nextBatterId;
  const wicketCountAfter = innings.wickets + (ball?.isWicket ? 0 : 1);
  const legalAfter = ball
    ? ball.overNumber * 6 + ball.ballInOver - Number(ball.legal) + Number(!illegal)
    : innings.legalBalls + Number(!illegal);
  const needsNext =
    Boolean(choice && choice !== 'retired') &&
    (mode === 'wicket' || !ball?.isWicket) &&
    wicketCountAfter < innings.wicketLimit &&
    legalAfter < innings.limitOvers * 6 &&
    replacements.length > 0 &&
    !previousNext;
  const showRuns = mode === 'edit' || choice === 'run out' || choice === 'obstructing the field';
  function confirm() {
    if (choice === 'retired')
      return onConfirm({
        type: 'retire',
        playerId: out,
        nextBatterId: next || undefined,
        retiredOut: true,
      });
    onConfirm({
      type: 'ball',
      runsOffBat: ['', 'no-ball'].includes(kind) && (!choice || showRuns) ? batRuns : 0,
      extraType: kind || null,
      extraRuns: kind ? Number(illegal) + extra : 0,
      noBallRunsAs: kind === 'no-ball' && noBallAs ? noBallAs : undefined,
      dismissalType: choice || null,
      dismissedPlayerId: chooseOut ? out : undefined,
      fielderId: needsFielder ? fielder : undefined,
      crossed: choice === 'run out' && crossed,
      nextBatterId: choice ? next || previousNext || undefined : undefined,
      note,
    });
  }
  return (
    <div className="stack">
      {mode === 'edit' && (
        <p className="caption">
          Innings {ball.inningsNumber} · {ball.overNumber}.{ball.ballInOver} ·{' '}
          {displayName(game, ball.batterId)}
        </p>
      )}
      <div className="stack-sm">
        <strong>Dismissal</strong>
        <div className="inline wrap">
          {mode === 'edit' && (
            <Chip selected={!choice} onClick={() => setType('')}>
              No wicket
            </Chip>
          )}
          {types.map((value) => (
            <Chip
              key={value}
              selected={value === choice}
              onClick={() => {
                setType(value);
                if (!['run out', 'obstructing the field'].includes(value)) {
                  setBatRuns(0);
                  setExtra(0);
                }
              }}
            >
              {value.toUpperCase() === 'LBW' ? 'LBW' : value[0].toUpperCase() + value.slice(1)}
            </Chip>
          ))}
        </div>
      </div>
      {needsFielder && (
        <PlayerSelect
          label="Fielder involved"
          items={fieldSide}
          value={fielder}
          onChange={setFielder}
        />
      )}
      {choice === 'stumped' && (
        <p className="caption">
          Wicketkeeper · {displayName(game, ball?.keeperId || innings.keeper)}
        </p>
      )}
      {chooseOut && (
        <PlayerSelect
          label="Batter out"
          items={batterSide.filter((player) => crease.includes(player.playerId))}
          value={out}
          onChange={setOut}
        />
      )}
      {(mode === 'edit' || (choice && choice !== 'retired')) && (
        <SelectField
          label="Delivery type"
          value={kind}
          onChange={(event) => {
            setKind(event.target.value);
            setExtra(0);
            if (!['', 'no-ball'].includes(event.target.value)) setBatRuns(0);
          }}
        >
          <option value="">Legal delivery</option>
          {extraTypes.map((extraType) => (
            <option value={extraType} key={extraType}>
              {extras[extraType]}
            </option>
          ))}
        </SelectField>
      )}
      {showRuns && ['', 'no-ball'].includes(kind) && (
        <div className="stack-sm">
          <strong>Bat runs</strong>
          <RunChips
            value={batRuns}
            onChange={(runs) => {
              setBatRuns(runs);
              if (runs) {
                setExtra(0);
                setNoBallAs('');
              }
            }}
          />
        </div>
      )}
      {showRuns && kind && !(kind === 'no-ball' && batRuns) && (
        <div className="stack-sm">
          <strong>{illegal ? 'Additional extras' : 'Extras'}</strong>
          <RunChips value={extra} onChange={setExtra} />
        </div>
      )}
      {kind === 'no-ball' && extra > 0 && (
        <SelectField
          label="Additional extras"
          value={noBallAs}
          onChange={(event) => setNoBallAs(event.target.value)}
        >
          <option value="">No-ball extras</option>
          <option value="bye">Byes</option>
          <option value="leg-bye">Leg byes</option>
        </SelectField>
      )}
      {!singleBatting && choice === 'run out' && (
        <Toggle
          label="Batters crossed on the attempted run"
          checked={crossed}
          onChange={setCrossed}
        />
      )}
      {choice && replacements.length > 0 && (
        <PlayerSelect
          label={needsNext ? 'Next batter' : 'Next batter (if needed)'}
          items={replacements}
          value={next}
          onChange={setNext}
        />
      )}
      {mode === 'edit' && (
        <Field
          label="Commentary note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={160}
        />
      )}
      <Button
        variant={mode === 'wicket' ? 'danger' : 'primary'}
        disabled={
          (mode === 'wicket' && !choice) ||
          (needsFielder && !fielder) ||
          (needsNext && !next) ||
          (['bye', 'leg-bye'].includes(kind) && !extra)
        }
        onClick={confirm}
      >
        {mode === 'wicket' ? 'Confirm wicket' : 'Save delivery'}
      </Button>
    </div>
  );
}

export function RetireForm({ game, innings, onConfirm }) {
  const [player, setPlayer] = useState(innings.striker);
  const [next, setNext] = useState('');
  const [out, setOut] = useState(false);
  return (
    <div className="stack">
      <PlayerSelect
        label="Batter"
        items={currentBatting(game).filter((item) =>
          [innings.striker, innings.nonStriker].includes(item.playerId),
        )}
        value={player}
        onChange={setPlayer}
      />
      <Toggle
        label="Retired out"
        description="Record a wicket for this retirement"
        checked={out}
        onChange={setOut}
      />
      <PlayerSelect
        label="Replacement batter (if available)"
        items={eligibleBatters(game)}
        value={next}
        onChange={setNext}
      />
      <Button
        variant="secondary"
        disabled={!player}
        onClick={() =>
          onConfirm({
            type: 'retire',
            playerId: player,
            retiredOut: out,
            nextBatterId: next || undefined,
          })
        }
      >
        Retire batter
      </Button>
    </div>
  );
}

export function PenaltyForm({ onConfirm }) {
  const [runs, setRuns] = useState(5);
  return (
    <div className="stack">
      <p>Add penalty runs to the batting team.</p>
      <Field
        label="Penalty runs"
        type="number"
        min={1}
        max={20}
        value={runs}
        onChange={(event) => setRuns(Number(event.target.value))}
      />
      <Button onClick={() => onConfirm({ type: 'penalty', runs })} disabled={runs < 1 || runs > 20}>
        <Plus size={18} /> Add {runs} runs
      </Button>
    </div>
  );
}

export function EndMatchForm({ onConfirm }) {
  const [resultType, setResultType] = useState('abandoned');
  const [reason, setReason] = useState('');
  return (
    <div className="stack">
      <SelectField
        label="Result"
        value={resultType}
        onChange={(event) => setResultType(event.target.value)}
      >
        <option value="abandoned">Abandoned</option>
        <option value="no-result">No result</option>
      </SelectField>
      <Field
        label="Reason"
        textarea
        maxLength={160}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <Button
        variant="danger"
        disabled={reason.trim().length < 2}
        onClick={() => onConfirm({ type: 'end-match', resultType, reason })}
      >
        End match
      </Button>
    </div>
  );
}
