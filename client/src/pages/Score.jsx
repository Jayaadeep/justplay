import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  CloudOff,
  Ellipsis,
  FilePenLine,
  Flag,
  Link2,
  Plus,
  Radio,
  RefreshCw,
  TimerReset,
  Trophy,
  Undo2,
} from 'lucide-react';
import {
  activeInnings,
  currentBatting,
  currentFielding,
  dismissalTypes,
  displayName,
  effectiveEvents,
  eligibleBatters,
  eligibleBowlers,
  extraTypes,
  fielderDismissals,
  nextInningsTeams,
  overText,
  teamPlayers,
} from '@just-play/cricket';
import { api, idOf, matchPath } from '../api';
import { ShareSheet } from '../components/home/MatchModals';
import { matchTitle, resultText } from '../components/MatchCard';
import { ChoiceList } from '../components/PlayerLookup';
import { BallChip, Batters, Bowler, OverChips, ScoreHero } from '../components/ScoreParts';
import {
  Bat,
  Button,
  Chip,
  Confetti,
  Empty,
  ErrorState,
  Field,
  IconButton,
  PageSkeleton,
  SelectField,
  Sheet,
  Toggle,
} from '../components/ui';
import { haptic, useOnline } from '../hooks';
import { shareLink } from '../share';
import { notify, notifyError } from '../store';
import useScoring from '../useScoring';
import './score.css';

const runOptions = [0, 1, 2, 3, 4, 5, 6];
const extras = { wide: 'Wide', 'no-ball': 'No Ball', bye: 'Bye', 'leg-bye': 'Leg Bye' };
const menu = [
  ['retire', 'Retire batter'],
  ['bowler', 'Change bowler'],
  ['keeper', 'Change keeper'],
  ['penalty', 'Penalty runs'],
  ['end-innings', 'End innings'],
  ['end-match', 'End match'],
  ['share', 'Share link'],
];
const options = (players) =>
  players.map((player) => ({ id: player.playerId, label: player.name, person: player }));

export default function Score() {
  const { id } = useParams();
  return <ScorePad key={id} id={id} />;
}

function ScorePad({ id }) {
  const score = useScoring(id);
  const { data, match, error, pending, act, refresh } = score;
  const [params, setParams] = useSearchParams();
  const online = useOnline();
  const [view, setView] = useState('');
  const [dismissedPrompt, setDismissed] = useState('');
  const [editing, setEditing] = useState(null);
  const [scorerCode, setScorerCode] = useState('');
  const [note, setNote] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [milestone, setMilestone] = useState(null);
  const timers = useRef({});
  const started = useRef(false);
  const game = data?.game;
  const singleBatting = Boolean(game?.definition?.singleBatting);
  const innings = game && activeInnings(game);
  const overKey = innings ? innings.number + ':' + innings.legalBalls + ':' + innings.wickets : '';
  const automatic = innings?.needsBatterEnd ? 'next' : innings?.needsBowler ? 'over' : '';
  const modal = view || (game?.status === 'live' && dismissedPrompt !== overKey ? automatic : '');
  const setup = Boolean(match?.lineup?.opener);
  const autoStart = params.get('start') === '1';
  useEffect(() => {
    if (autoStart && setup && game?.status === 'upcoming' && !started.current && online) {
      started.current = true;
      act({ type: 'start' });
      setParams({}, { replace: true });
    }
  }, [act, autoStart, game?.status, online, setParams, setup]);
  useEffect(() => {
    const activeTimers = timers.current;
    return () => Object.values(activeTimers).forEach(clearTimeout);
  }, []);

  if (!data || !match)
    return error ? (
      <div className="page page-narrow">
        <ErrorState error={error} retry={refresh} />
      </div>
    ) : (
      <PageSkeleton />
    );
  const back = matchPath(match);
  const team = [match.teamA, match.teamB].find((item) => idOf(item) === innings?.battingTeam);
  const publicUrl = new URL(back, location.origin).href;
  const deliveryList = game.innings.flatMap((item) => item.deliveries).toReversed();
  const active = game.status === 'live' && !innings.needsBatterEnd && !innings.needsBowler;
  const clearSheet = () => {
    setView('');
    if (automatic) setDismissed(overKey);
  };
  const share = () => shareLink(matchTitle(match), publicUrl).catch(notifyError);
  const status = score.syncStatus || (!online ? 'Saving offline' : pending ? 'Syncing' : 'Synced');
  function timed(set, key, value, duration) {
    clearTimeout(timers.current[key]);
    set(value);
    timers.current[key] = setTimeout(() => set(null), duration);
  }

  function commit(action) {
    const result = act(action.type === 'ball' ? { ...action, ...(note && { note }) } : action);
    if (!result) return null;
    setView('');
    setDismissed('');
    if (result.delivery) {
      setNote('');
      const { delivery } = result;
      const next = activeInnings(result.game);
      const boundary = delivery.runsOffBat === 4 ? 'FOUR' : delivery.runsOffBat === 6 ? 'SIX' : '';
      const label = delivery.isWicket ? 'WICKET' : boundary;
      if (label) timed(setFeedback, 'feedback', { label, id: delivery.id }, 590);
      if (delivery.isWicket) haptic([30, 30, 60]);
      const batter = next.batting[delivery.batterId];
      const oldRuns = innings.batting[delivery.batterId].runs;
      const milestoneRuns = [25, 50, 100].findLast(
        (limit) => batter.runs >= limit && oldRuns < limit,
      );
      const wickets = next.bowling[delivery.bowlerId]?.wickets;
      const oldWickets = innings.bowling[delivery.bowlerId]?.wickets || 0;
      if (milestoneRuns)
        timed(
          setMilestone,
          'milestone',
          displayName(game, batter.playerId) + ' reaches ' + milestoneRuns + ' runs',
          2000,
        );
      else if ([3, 5].includes(wickets) && wickets > oldWickets)
        timed(
          setMilestone,
          'milestone',
          displayName(game, delivery.bowlerId) + ' takes ' + wickets + ' wickets',
          2000,
        );
    }
    return result;
  }

  function undo() {
    const result = commit({ type: 'undo' });
    if (result?.undone)
      notify('Last ball undone', {
        timeout: 4000,
        action: { label: 'Redo', run: () => commit(result.undone) },
      });
  }
  const canUndo = effectiveEvents(data.history).some(
    (entry) => entry.inningsNumber === innings?.number && entry.action.type === 'ball',
  );
  const menuItem = (key) => {
    if (key === 'share') {
      setView('share');
      if (!scorerCode) {
        api(`/matches/${id}/scorer-code`, { method: 'POST', body: {} })
          .then((res) => setScorerCode(res.scorerCode || ''))
          .catch(() => {});
      }
      return;
    }
    setView(key);
  };
  const overEnded = Boolean(innings && innings.legalBalls > 0 && innings.legalBalls % 6 === 0);
  const label =
    modal === 'over'
      ? singleBatting && !overEnded
        ? 'Wicket · Next bowler'
        : 'Over complete'
      : modal === 'next'
        ? 'Choose the next batter'
        : modal === 'deliveries'
          ? 'Edit a delivery'
          : modal === 'edit'
            ? 'Edit delivery'
            : modal === 'wicket'
              ? 'Record a wicket'
              : modal === 'menu'
                ? 'Match controls'
                : modal === 'note'
                  ? 'Note for the next ball'
                  : modal === 'open'
                    ? 'Opening players'
                    : modal === 'award'
                      ? 'Player of the match'
                      : extras[modal] || menu.find(([key]) => key === modal)?.[1];
  const inningsEnded = Boolean(innings?.ended);
  return (
    <div className="page score-page">
      <header className="score-header">
        <IconButton label="Back to match" to={back}>
          <ChevronLeft />
        </IconButton>
        <div className="score-header-title">
          <strong>{matchTitle(match)}</strong>
          <small>
            {match.oversPerInnings} overs · {match.venue}
            {match.code ? ` · Code ${match.code}` : ''}
          </small>
        </div>
        <span className={'sync-chip ' + (status === 'Synced' ? 'synced' : '')}>
          {status === 'Synced' ? (
            <Check size={15} />
          ) : !online ? (
            <CloudOff size={15} />
          ) : (
            <RefreshCw size={15} />
          )}
          <span>{status}</span>
        </span>
        <IconButton label="Match controls" onClick={() => setView('menu')}>
          <Ellipsis />
        </IconButton>
      </header>
      {score.conflict && (
        <div className="score-conflict card panel stack-sm" role="alert">
          <strong>Review a queued action</strong>
          <p>{score.conflict.message}</p>
          <div className="inline wrap">
            <Button variant="secondary" onClick={score.retry}>
              Retry sync
            </Button>
            <Button variant="ghost" onClick={score.discard}>
              Discard this action
            </Button>
          </div>
        </div>
      )}
      {game.status === 'upcoming' && (
        <div className="score-intermission card">
          <div className="empty-art">
            <Bat />
          </div>
          <h1>{setup ? 'Ready to score?' : 'Finish setting up'}</h1>
          <p>
            {setup
              ? 'Start the first innings when the players are ready.'
              : 'Record the toss and choose the opening players.'}
          </p>
          {setup ? (
            <Button onClick={() => commit({ type: 'start' })}>
              <Radio size={18} /> Start scoring
            </Button>
          ) : (
            <Button to={'/score?setup=' + id}>Set up the match</Button>
          )}
        </div>
      )}
      {game.status === 'live' && (
        <div className="score-layout">
          <div className="score-content stack-sm">
            <ScoreHero innings={innings} team={team?.name} feedback={feedback?.label}>
              <AnimatePresence>
                {feedback && (
                  <motion.div
                    key={feedback.id}
                    className={'event-banner event-' + feedback.label.toLowerCase()}
                    initial={{ opacity: 0, x: -28, scale: 0.85 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={{ opacity: 0, x: 18 }}
                    aria-live="polite"
                  >
                    {feedback.label}
                    {feedback.label === 'WICKET' ? '!' : ''}
                    {feedback.label === 'SIX' && <Confetti />}
                  </motion.div>
                )}
              </AnimatePresence>
            </ScoreHero>
            {innings.freeHit && (
              <div className="free-hit">
                <Flag size={15} /> Free hit on the next delivery
              </div>
            )}
            <Batters innings={innings} game={game} swap={() => commit({ type: 'swap-strike' })} />
            <Bowler
              innings={innings}
              game={game}
              change={() => setView(innings.needsBowler ? 'over' : 'bowler')}
            />
            <div className="card current-over">
              <div className="spread">
                <strong>This over</strong>
                <span className="caption">
                  Over{' '}
                  {Math.max(1, Math.floor(innings.legalBalls / 6) + (innings.needsBowler ? 0 : 1))}
                </span>
              </div>
              <OverChips innings={innings} />
            </div>
          </div>
          <div className="score-actions">
            <div className="score-actions-head">
              <strong>Score delivery</strong>
              <Button variant="ghost" onClick={() => setView('note')}>
                <FilePenLine size={16} />
                {note ? 'Edit note' : 'Add note'}
              </Button>
            </div>
            <div className="run-pad">
              {[0, 1, 2, 3, 4, 6].map((run) => (
                <Button
                  key={run}
                  variant={run === 6 ? 'primary' : 'secondary'}
                  className={run === 4 ? 'run-four' : ''}
                  disabled={!active}
                  onClick={() => commit({ type: 'ball', runsOffBat: run })}
                >
                  {run}
                </Button>
              ))}
              {['wide', 'no-ball', 'wicket'].map((kind) => (
                <Button
                  key={kind}
                  variant={kind === 'wicket' ? 'danger' : 'secondary'}
                  className="run-label"
                  disabled={!active}
                  onClick={() => setView(kind)}
                >
                  {extras[kind] || 'Wicket'}
                </Button>
              ))}
            </div>
            <div className="run-secondary">
              {['bye', 'leg-bye'].map((kind) => (
                <Button
                  key={kind}
                  variant="secondary"
                  disabled={!active}
                  onClick={() => setView(kind)}
                >
                  {extras[kind]}
                </Button>
              ))}
              <Button variant="secondary" disabled={!canUndo} onClick={undo}>
                <Undo2 size={15} /> Undo
              </Button>
              <Button variant="secondary" onClick={() => setView('menu')}>
                <Ellipsis size={17} /> More
              </Button>
            </div>
            <div className="score-action-foot">
              <Button variant="ghost" onClick={share}>
                <Link2 size={17} /> Share live link
              </Button>
            </div>
          </div>
        </div>
      )}
      {game.status === 'innings-break' && (
        <div className="score-intermission card">
          <div className="empty-art">
            <TimerReset />
          </div>
          <h1>
            {game.interval === 'tied'
              ? 'Scores are level'
              : game.interval === 'super-chase'
                ? 'Super Over break'
                : 'Innings break'}
          </h1>
          <p>
            {team?.name} {innings.runs}/{innings.wickets} ·{' '}
            {overText(innings.legalBalls, innings.ballsPerOver)} overs
          </p>
          {game.interval !== 'tied' && (
            <div className="target-box">
              <span>Target</span>
              <strong>{innings.runs + 1}</strong>
            </div>
          )}
          <div className="inline wrap">
            <Button onClick={() => setView('open')}>
              {game.interval === 'tied' ? 'Start Super Over' : 'Start next innings'}{' '}
              <ChevronRight size={18} />
            </Button>
            {game.interval === 'tied' && (
              <Button variant="secondary" onClick={() => commit({ type: 'accept-tie' })}>
                Record a tie
              </Button>
            )}
          </div>
        </div>
      )}
      {['completed', 'abandoned'].includes(game.status) && (
        <div className="score-intermission card">
          <div className="empty-art">
            <Trophy />
          </div>
          <h1>{resultText({ ...match, result: game.result })}</h1>
          <p>{game.result?.reason || 'Match complete'}</p>
          <div className="inline wrap">
            <Button to={back}>View scorecard</Button>
            {game.status === 'completed' && game.result.type !== 'no-result' && (
              <Button variant="secondary" onClick={() => setView('award')}>
                {game.playerOfMatch ? 'Change award' : 'Player of the match'}
              </Button>
            )}
          </div>
        </div>
      )}
      {inningsEnded && (
        <div className="score-after inline wrap">
          <Button variant="secondary" disabled={!canUndo} onClick={undo}>
            <Undo2 size={17} /> Undo last ball
          </Button>
          <Button
            variant="secondary"
            disabled={!deliveryList.length}
            onClick={() => setView('deliveries')}
          >
            <FilePenLine size={17} /> Edit deliveries
          </Button>
          <Button variant="ghost" onClick={share}>
            <Link2 size={17} /> Share live link
          </Button>
        </div>
      )}
      <AnimatePresence>
        {milestone && (
          <motion.div
            className="milestone-card card"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            role="status"
          >
            <Trophy size={20} /> {milestone}
          </motion.div>
        )}
      </AnimatePresence>
      {modal === 'share' && (
        <ShareSheet
          title={matchTitle(match)}
          code={match.code}
          url={new URL(match.code ? '/join/' + match.code : back, location.origin).href}
          onClose={clearSheet}
        >
          {scorerCode && (
            <div className="jp-share-code-box">
              <span>Co-scorer invite code</span>
              <strong className="mono">{scorerCode}</strong>
            </div>
          )}
        </ShareSheet>
      )}
      {modal && modal !== 'share' && (
        <Sheet key={modal} title={label} onClose={clearSheet}>
          {modal === 'menu' && (
            <div>
              {menu
                .filter(
                  ([key]) =>
                    (!singleBatting || key !== 'keeper') &&
                    (key === 'share' ||
                      (key === 'end-match' && !['completed', 'abandoned'].includes(game.status)) ||
                      game.status === 'live'),
                )
                .map(([key, title]) => (
                  <button
                    key={key}
                    type="button"
                    className="list-row"
                    onClick={() => menuItem(key)}
                  >
                    <span className="list-row-text">
                      <strong>{title}</strong>
                    </span>
                    <ChevronRight size={18} />
                  </button>
                ))}
              <button type="button" className="list-row" onClick={() => setView('deliveries')}>
                <FilePenLine size={18} />
                <span className="list-row-text">
                  <strong>Edit previous delivery</strong>
                </span>
                <ChevronRight size={18} />
              </button>
            </div>
          )}
          {extras[modal] && <ExtraSheet kind={modal} onConfirm={commit} />}
          {modal === 'wicket' && (
            <DeliveryEditor mode="wicket" game={game} innings={innings} onConfirm={commit} />
          )}
          {modal === 'edit' && (
            <DeliveryEditor
              mode="edit"
              game={game}
              innings={game.innings[editing.inningsNumber - 1]}
              ball={editing}
              onConfirm={(ball) => commit({ type: 'edit', targetId: editing.id, ball })}
            />
          )}
          {modal === 'deliveries' &&
            (deliveryList.length ? (
              deliveryList.map((ball) => (
                <button
                  className="list-row"
                  type="button"
                  key={ball.id}
                  onClick={() => {
                    setEditing(ball);
                    setView('edit');
                  }}
                >
                  <BallChip ball={ball} />
                  <span className="list-row-text">
                    <strong>
                      Innings {ball.inningsNumber} · {ball.overNumber}.{ball.ballInOver}
                    </strong>
                    <small>{ball.commentary}</small>
                  </span>
                  <ChevronRight size={18} />
                </button>
              ))
            ) : (
              <Empty title="No deliveries to edit" />
            ))}
          {modal === 'note' && (
            <div className="stack">
              <Field
                label="Commentary note"
                textarea
                value={note}
                maxLength={160}
                onChange={(event) => setNote(event.target.value)}
              />
              <Button onClick={() => setView('')}>Done</Button>
            </div>
          )}
          {['over', 'bowler', 'keeper', 'next', 'award'].includes(modal) && (
            <div className="stack-sm">
              {modal === 'over' &&
                (overEnded ? (
                  <>
                    <OverChips
                      innings={innings}
                      summary={innings.overSummaries.at(-1)}
                      fill={false}
                    />
                    <div className="spread">
                      <p>{innings.overSummaries.at(-1)?.runs} runs in the over</p>
                      {innings.overSummaries.at(-1)?.maiden && <Chip selected>Maiden</Chip>}
                    </div>
                    <h3>Choose the next bowler</h3>
                  </>
                ) : (
                  <p className="muted">Wicket fell — choose the next bowler to continue.</p>
                ))}
              <ChoiceList
                items={options(
                  modal === 'keeper'
                    ? currentFielding(game).filter((person) => person.playerId !== innings.bowler)
                    : modal === 'next'
                      ? eligibleBatters(game)
                      : modal === 'award'
                        ? [...game.definition.lineup.teamA, ...game.definition.lineup.teamB]
                        : eligibleBowlers(game, { replacing: !innings.needsBowler }),
                )}
                selected={modal === 'award' ? game.playerOfMatch : undefined}
                onPick={(playerId) =>
                  commit({
                    type:
                      modal === 'next'
                        ? 'next-batter'
                        : modal === 'award'
                          ? 'award'
                          : modal === 'keeper'
                            ? 'change-keeper'
                            : 'change-bowler',
                    playerId,
                    midOver: modal === 'bowler',
                  })
                }
              />
              {modal === 'over' && (
                <Button variant="ghost" disabled={!canUndo} onClick={undo}>
                  <Undo2 size={17} /> Undo last ball
                </Button>
              )}
            </div>
          )}
          {modal === 'retire' && <RetireForm game={game} innings={innings} onConfirm={commit} />}
          {modal === 'penalty' && <Penalty onConfirm={commit} />}
          {modal === 'end-innings' && (
            <div className="stack">
              <p>
                Close this innings at the current score of {innings.runs}/{innings.wickets}?
              </p>
              <Button variant="danger" onClick={() => commit({ type: 'end-innings' })}>
                End innings
              </Button>
            </div>
          )}
          {modal === 'end-match' && <EndMatch onConfirm={commit} />}
          {modal === 'open' && <OpenInnings game={game} onConfirm={commit} />}
        </Sheet>
      )}
      {match.canScore && game.status === 'upcoming' && (
        <Link className="caption score-back" to={back}>
          <CircleHelp size={15} /> Match details
        </Link>
      )}
    </div>
  );
}

function RunChips({ value, onChange, min = 0 }) {
  return (
    <div className="inline wrap run-chips">
      {runOptions
        .filter((run) => run >= min)
        .map((run) => (
          <Chip key={run} selected={run === value} onClick={() => onChange(run)}>
            {run}
          </Chip>
        ))}
    </div>
  );
}

function ExtraSheet({ kind, onConfirm }) {
  const illegal = ['wide', 'no-ball'].includes(kind);
  const [runs, setRuns] = useState(illegal ? 0 : 1);
  const [as, setAs] = useState('bat');
  return (
    <div className="stack">
      <p>
        {illegal
          ? 'One automatic extra. Add any runs from the delivery.'
          : 'How many runs were completed?'}
      </p>
      <RunChips value={runs} onChange={setRuns} />
      {kind === 'no-ball' && runs > 0 && (
        <SelectField
          label="Credit additional runs as"
          value={as}
          onChange={(event) => setAs(event.target.value)}
        >
          <option value="bat">Bat runs</option>
          <option value="extra">No-ball extras</option>
          <option value="bye">Byes</option>
          <option value="leg-bye">Leg byes</option>
        </SelectField>
      )}
      <Button
        className="button-block"
        disabled={!illegal && !runs}
        onClick={() =>
          onConfirm({
            type: 'ball',
            runsOffBat: kind === 'no-ball' && as === 'bat' ? runs : 0,
            extraType: kind,
            extraRuns: illegal ? 1 + (kind === 'no-ball' && as === 'bat' ? 0 : runs) : runs,
            noBallRunsAs: ['bye', 'leg-bye'].includes(as) ? as : undefined,
          })
        }
      >
        Confirm {runs + Number(illegal)} {runs + Number(illegal) === 1 ? 'run' : 'runs'}
      </Button>
    </div>
  );
}

function PlayerSelect({ label, items, value, onChange }) {
  return (
    <SelectField
      label={label}
      value={value || ''}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">Choose a player</option>
      {items.map((player) => (
        <option value={player.playerId} key={player.playerId}>
          {player.name}
        </option>
      ))}
    </SelectField>
  );
}

function DeliveryEditor({ game, innings, mode, ball, onConfirm }) {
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
          {extraTypes.map((type) => (
            <option value={type} key={type}>
              {extras[type]}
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

function RetireForm({ game, innings, onConfirm }) {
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
function Penalty({ onConfirm }) {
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
function EndMatch({ onConfirm }) {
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
function OpenInnings({ game, onConfirm }) {
  const { battingTeam, bowlingTeam } = nextInningsTeams(game);
  const batting = teamPlayers(game, battingTeam);
  const bowling = teamPlayers(game, bowlingTeam);
  const singleBatting = Boolean(game.definition.singleBatting);
  const slots = singleBatting
    ? [
        ['striker', 'Opening batter', batting],
        ['bowler', 'Opening bowler', bowling],
      ]
    : [
        ['striker', 'Opening batter', batting, 'nonStriker'],
        ['nonStriker', 'Non-striker', batting, 'striker'],
        ['bowler', 'Opening bowler', bowling, 'keeper'],
        ['keeper', 'Wicketkeeper', bowling, 'bowler'],
      ];
  const [picks, setPicks] = useState({});
  return (
    <div className="stack">
      {slots.map(([key, label, list, other]) => (
        <PlayerSelect
          key={key}
          label={label}
          items={other ? list.filter((item) => item.playerId !== picks[other]) : list}
          value={picks[key]}
          onChange={(value) => setPicks({ ...picks, [key]: value })}
        />
      ))}
      <Button
        disabled={!slots.every(([key]) => picks[key])}
        onClick={() => onConfirm({ type: 'open-innings', ...picks })}
      >
        Start innings
      </Button>
    </div>
  );
}
