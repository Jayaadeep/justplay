import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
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
  RefreshCw,
  Trophy,
  Undo2,
} from 'lucide-react';
import { activeInnings, displayName, effectiveEvents } from '@just-play/cricket';
import { api, idOf, matchPath } from '@/api/apiClient';
import { ShareSheet } from '@/components/common/ShareSheet';
import { matchTitle } from '@/components/matches/MatchCard';
import {
  BallChip,
  Batters,
  Bowler,
  OverChips,
  ScoreHero,
} from '@/components/scoring/ScoreboardParts';
import BowlerPicker from '@/components/scoring/BowlerPicker';
import InningsBreak, { OpenInnings } from '@/components/scoring/InningsBreak';
import RunPad, { ExtraSheet } from '@/components/scoring/RunPad';
import { extras, scoreMenu } from '@/components/scoring/scoringHelpers';
import WicketSheet, {
  EndMatchForm,
  PenaltyForm,
  RetireForm,
} from '@/components/scoring/WicketSheet';
import {
  Button,
  Confetti,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  PageSkeleton,
  Sheet,
} from '@/components/ui';
import { useOnline } from '@/hooks/useOnline';
import { haptic } from '@/utils/haptics';
import { shareLink } from '@/utils/share';
import { notify, notifyError } from '@/stores/uiStore';
import useScoring from '@/hooks/useScoring';
import './ScoringPage.css';

export default function ScoringPage() {
  const { id } = useParams();
  return (
    <MotionConfig reducedMotion="user">
      <ScorePad key={id} id={id} />
    </MotionConfig>
  );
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
                      : extras[modal] || scoreMenu.find(([key]) => key === modal)?.[1];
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

      {game.status === 'live' ? (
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

          <RunPad
            active={active}
            canUndo={canUndo}
            note={note}
            onRun={(run) => commit({ type: 'ball', runsOffBat: run })}
            onView={setView}
            onUndo={undo}
            onShare={share}
          />
        </div>
      ) : (
        <InningsBreak
          game={game}
          match={match}
          innings={innings}
          team={team}
          setup={setup}
          matchId={id}
          back={back}
          onStart={() => commit({ type: 'start' })}
          onOpenNext={() => setView('open')}
          onAcceptTie={() => commit({ type: 'accept-tie' })}
          onAward={() => setView('award')}
        />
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
              {scoreMenu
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
            <WicketSheet mode="wicket" game={game} innings={innings} onConfirm={commit} />
          )}
          {modal === 'edit' && (
            <WicketSheet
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
              <EmptyState title="No deliveries to edit" />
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
            <BowlerPicker
              modal={modal}
              game={game}
              innings={innings}
              overEnded={overEnded}
              canUndo={canUndo}
              onPick={commit}
              onUndo={undo}
            />
          )}
          {modal === 'retire' && <RetireForm game={game} innings={innings} onConfirm={commit} />}
          {modal === 'penalty' && <PenaltyForm onConfirm={commit} />}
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
          {modal === 'end-match' && <EndMatchForm onConfirm={commit} />}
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
