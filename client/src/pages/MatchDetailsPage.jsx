import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { motion, MotionConfig } from 'framer-motion';
import {
  ArrowUpRight,
  Bell,
  Calendar,
  Check,
  ChevronLeft,
  Info,
  Link2,
  MapPin,
  Play,
  Plus,
  Radio,
  Send,
  Share2,
  Users,
  WifiOff,
} from 'lucide-react';
import { activeInnings, displayName, overText, runRates } from '@just-play/cricket';
import { api, idOf, matchPath } from '@/api/apiClient';
import { ShareSheet } from '@/components/common/ShareSheet';
import { JoinMatchSheet } from '@/components/matches/JoinMatchSheet';
import { formatDate, matchTitle, resultText, TeamMark } from '@/components/matches/MatchCard';
import MatchSummary from '@/components/matches/MatchSummary';
import { MomentGrid } from '@/components/moments/MomentGrid';
import { PlayerLookup } from '@/components/common/PlayerLookup';
import {
  BallChip,
  Batters,
  Bowler,
  dismissalText,
  economy,
  OverChips,
  ScoreNumber,
  strikeRate,
} from '@/components/scoring/ScoreboardParts';
import {
  Avatar,
  Button,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
  LiveBadge,
  PageSkeleton,
  Sheet,
  Tabs,
} from '@/components/ui';
import { useResource } from '@/hooks/useResource';
import { mergeMatchPatch, useMatchStream } from '@/api/realtimeClient';
import { whatsappUrl } from '@/utils/share';
import { useAuth } from '@/stores/authStore';
import { notify, notifyError } from '@/stores/uiStore';
import './MatchDetailsPage.css';

const tabNames = ['Live', 'Scorecard', 'Commentary', 'Moments', 'Info'];

export default function MatchDetailsPage() {
  const { id } = useParams();
  return (
    <MotionConfig reducedMotion="user">
      <Viewer key={id} id={id} />
    </MotionConfig>
  );
}

function Viewer({ id }) {
  const [parameters, setParameters] = useSearchParams();
  const token = parameters.get('token') || undefined;
  const path = '/matches/' + id;
  const query = token ? '?token=' + encodeURIComponent(token) : '';
  const resource = useResource(path + query);
  const match = resource.data;
  const [updates, setUpdates] = useState(null);
  const [watching, setWatching] = useState(null);
  const [sheet, setSheet] = useState('');
  const [compact, setCompact] = useState(false);
  const [now, setNow] = useState(Date.now());
  const watchBusy = useRef(false);
  const sentinel = useRef(null);
  const user = useAuth((state) => state.user);
  const navigate = useNavigate();
  const game = (updates?.revision > (match?.revision ?? -1) && updates.state) || match?.state;
  const innings = game && activeInnings(game);
  const status = game?.status || match?.status;
  const live = ['live', 'innings-break'].includes(status);
  const streaming = useMatchStream(
    match ? id : null,
    token,
    (patch) => {
      setUpdates((known) => {
        if (known && patch.revision <= known.revision) return known;
        const baseState = known?.state || match?.state;
        return {
          ...patch,
          state: mergeMatchPatch(baseState, patch),
        };
      });
      setNow(Date.now());
    },
    resource.reload,
  );
  const tab = tabNames.find((item) => item.toLowerCase() === parameters.get('tab')) || 'Live';
  const moments = useResource(
    tab === 'Moments'
      ? '/moments?' + new URLSearchParams({ matchId: id, ...(token && { token }), limit: 24 })
      : null,
  );
  const completed = Boolean(game?.result && ['completed', 'abandoned'].includes(status));
  const url = match ? new URL(matchPath(match), location.origin).href : location.href;
  const owner = match?.createdBy === user?._id;

  const hasMatch = Boolean(match);
  useEffect(() => {
    if (!sentinel.current) return;
    const observer = new IntersectionObserver(([entry]) => setCompact(!entry.isIntersecting), {
      rootMargin: '-135px 0px 0px',
    });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [hasMatch]);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 12000);
    return () => clearInterval(timer);
  }, [live]);

  function setTab(value) {
    const next = new URLSearchParams(parameters);
    next.set('tab', value.toLowerCase());
    setParameters(next, { replace: true });
  }
  async function toggleWatch() {
    if (!user) return navigate('/login?next=' + encodeURIComponent(matchPath(match)));
    if (watchBusy.current) return;
    watchBusy.current = true;
    const previous = watching ?? match.watching;
    setWatching(!previous);
    try {
      await api('/matches/' + id + '/watch', { method: previous ? 'DELETE' : 'POST' });
      notify(previous ? 'Match reminder removed' : 'You’re following this match');
    } catch (error) {
      setWatching(previous);
      notifyError(error);
    } finally {
      watchBusy.current = false;
    }
  }
  async function assignScorer(playerId, action = 'add') {
    try {
      await api(path + '/scorers', { method: 'PATCH', body: { userId: playerId, action } });
      setSheet('');
      resource.reload();
      notify(action === 'remove' ? 'Extra scorer removed' : 'Scorer assigned');
    } catch (error) {
      notifyError(error);
    }
  }

  if (!match)
    return resource.error ? (
      <div className="page page-narrow">
        <ErrorState error={resource.error} retry={resource.reload} />
      </div>
    ) : (
      <PageSkeleton />
    );
  const watched = watching ?? match.watching;
  const recent = Math.max(
    0,
    Math.floor((now - new Date(updates?.updatedAt || match.updatedAt).getTime()) / 60000),
  );
  const activeTeam = [match.teamA, match.teamB].find((team) => idOf(team) === innings?.battingTeam);
  return (
    <div className="page viewer-page">
      <header className="viewer-toolbar">
        <IconButton label="Back to matches" to="/matches">
          <ChevronLeft />
        </IconButton>
        <div className="viewer-toolbar-title">
          {live ? <LiveBadge icon /> : <Chip>{completed ? 'Full time' : 'Upcoming'}</Chip>}
          {compact && innings && (
            <strong>
              {activeTeam?.shortName} {innings.runs}/{innings.wickets} (
              {overText(innings.legalBalls, innings.ballsPerOver || match.ballsPerOver)})
            </strong>
          )}
        </div>
        <IconButton label="Share match" onClick={() => setSheet('share')}>
          <Share2 />
        </IconButton>
        <IconButton
          label={watched ? 'Unfollow match' : 'Follow match'}
          aria-pressed={watched}
          className={watched ? 'text-green' : ''}
          onClick={toggleWatch}
        >
          <Bell fill={watched ? 'currentColor' : 'none'} />
        </IconButton>
      </header>
      {live && streaming.disconnected && (
        <div className="offline-banner viewer-disconnected">
          <WifiOff size={15} /> Live connection paused. Checking the score every 10 seconds.
        </div>
      )}
      <div className="viewer-hero" ref={sentinel}>
        <MatchHero match={match} game={game} />
      </div>
      <div className="viewer-meta">
        <span className="caption">
          {live ? (recent ? 'Updated ' + recent + 'm ago' : 'Updated just now') : match.venue}
        </span>
        {match.canScore && (
          <Button to={'/score/' + id} variant="ghost">
            {status === 'upcoming' ? 'Start scoring' : 'Open score pad'} <ArrowUpRight size={17} />
          </Button>
        )}
      </div>
      <Tabs className="viewer-tabs" items={tabNames} value={tab} onChange={setTab} />
      <div className="viewer-tab-panel" role="tabpanel" aria-label={tab}>
        {tab === 'Live' &&
          (completed ? (
            <div className="stack">
              <MatchSummary match={match} game={game} url={url} />
              <LeaderboardRuleNote match={match} onClaim={() => setSheet('claim')} />
            </div>
          ) : innings ? (
            <div className="live-panel">
              <div className="stack-sm">
                <Batters game={game} innings={innings} />
                <Bowler game={game} innings={innings} />
              </div>
              <div className="card panel stack-sm">
                <div className="spread">
                  <strong>This over</strong>
                  {game.interval && <Chip>Innings break</Chip>}
                </div>
                <OverChips innings={innings} />
                {innings.deliveries.length > 0 && (
                  <div className="recent-deliveries">
                    <span className="caption">Last six deliveries</span>
                    <div className="ball-chips">
                      {innings.deliveries.slice(-6).map((ball) => (
                        <BallChip key={ball.id} ball={ball} />
                      ))}
                    </div>
                  </div>
                )}
                <p className="caption">
                  Partnership ·{' '}
                  <strong>
                    {innings.partnership.runs} runs ({innings.partnership.balls} balls)
                  </strong>
                </p>
                {innings.fallOfWickets.length > 0 && (
                  <p className="caption">
                    Last wicket · <strong>{lastWicket(game, innings)}</strong>
                  </p>
                )}
              </div>
              <LeaderboardRuleNote match={match} onClaim={() => setSheet('claim')} />
            </div>
          ) : (
            <EmptyState
              icon={Radio}
              title="Waiting for the first ball"
              detail={'Scheduled for ' + formatDate(match.scheduledAt)}
              action={match.canScore ? 'Open score pad' : undefined}
              to={'/score/' + id}
            />
          ))}
        {tab === 'Scorecard' &&
          (game?.innings.length ? (
            <Scorecard game={game} match={match} />
          ) : (
            <EmptyState title="Scorecard appears after the first innings starts" />
          ))}
        {tab === 'Commentary' &&
          (game?.innings.some((item) => item.deliveries.length) ? (
            <Commentary game={game} />
          ) : (
            <EmptyState title="No deliveries yet" />
          ))}
        {tab === 'Moments' && (
          <div className="stack-sm">
            <div className="spread">
              <h2>Match Moments</h2>
              <Button variant="ghost" to={'/moments/upload?match=' + id}>
                <Plus size={18} /> Add a Moment
              </Button>
            </div>
            {moments.pending ? (
              <PageSkeleton />
            ) : moments.error ? (
              <ErrorState error={moments.error} retry={moments.reload} />
            ) : (
              <MomentGrid
                items={moments.data?.items}
                emptyTitle="No clips attached to this match"
              />
            )}
          </div>
        )}
        {tab === 'Info' && (
          <MatchInfo
            match={match}
            owner={owner}
            assign={() => setSheet('scorer')}
            onClaim={() => setSheet('claim')}
          />
        )}
      </div>
      <div className="viewer-floating">
        <a
          href={whatsappUrl(matchTitle(match) + '\n' + url)}
          target="_blank"
          rel="noreferrer"
          className="button button-secondary"
        >
          <Send size={18} className="text-green" /> WhatsApp
        </a>
        {status === 'upcoming' ? (
          <Button variant="secondary" onClick={() => downloadCalendar(match, url)}>
            <Calendar size={18} /> Add to calendar
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => setSheet('share')}>
            <Share2 size={17} /> Share
          </Button>
        )}
      </div>
      {sheet === 'share' && (
        <ShareSheet
          title={matchTitle(match)}
          code={match.code}
          url={new URL(match.code ? '/join/' + match.code : matchPath(match), location.origin).href}
          onClose={() => setSheet('')}
        />
      )}
      {sheet === 'claim' && match.code && (
        <JoinMatchSheet
          code={match.code}
          onClose={() => {
            setSheet('');
            resource.reload();
          }}
        />
      )}
      {sheet === 'scorer' && (
        <Sheet title="Assign a scorer" onClose={() => setSheet('')}>
          <div className="stack">
            <p className="muted">The creator can assign one other player to score.</p>
            {match.scorers.length > 1 && (
              <div className="list-row">
                <Avatar person={match.scorers[1]} />
                <span className="list-row-text">
                  <strong>{match.scorers[1].name}</strong>
                  <small>Assigned scorer</small>
                </span>
                <Button
                  variant="ghost"
                  onClick={() => assignScorer(match.scorers[1]._id, 'remove')}
                >
                  Remove
                </Button>
              </div>
            )}
            <PlayerLookup
              exclude={[match.createdBy]}
              onPick={(person) => assignScorer(person._id, 'add')}
            />
          </div>
        </Sheet>
      )}
    </div>
  );
}

function MatchHero({ match, game }) {
  const innings = game && activeInnings(game);
  const rates = innings && runRates(innings);
  const chase =
    rates?.needed !== null && rates?.needed !== undefined && game.status !== 'completed';
  const progress = innings
    ? Math.min(
        100,
        (innings.legalBalls / (innings.limitOvers * (Number(innings.ballsPerOver) || 6))) * 100,
      )
    : 0;
  const chaseMeter = chase
    ? Math.min(
        99,
        Math.max(
          1,
          Math.round(
            50 +
              (rates.remaining - rates.needed * 0.85) * 1.35 +
              (innings.wicketLimit - innings.wickets - 3) * 4,
          ),
        ),
      )
    : 0;
  return (
    <div className="card viewer-score">
      <div className="viewer-score-title">
        <span>
          {match.oversPerInnings} overs · {match.ballType} ball
          {match.singleBatting ? ' · Single batting' : ''}
        </span>
        <h1>{matchTitle(match)}</h1>
      </div>
      <div className="viewer-sides">
        {[match.teamA, match.teamB].map((team, index) => {
          const played = game?.innings.filter((item) => item.battingTeam === idOf(team)).at(-1);
          return (
            <div className="viewer-side" key={idOf(team)}>
              <TeamMark team={team} alternate={Boolean(index)} size={56} />
              <strong>{team.name}</strong>
              <div className="viewer-score-digits">
                <ScoreNumber innings={played} />
              </div>
              <p className="caption">
                {played
                  ? overText(played.legalBalls, played.ballsPerOver || match.ballsPerOver) +
                    ' overs'
                  : game?.innings.length
                    ? 'Yet to bat'
                    : team.shortName}
              </p>
            </div>
          );
        })}
      </div>
      {rates && (
        <div className="viewer-rates">
          <span>
            CRR <strong>{rates.current.toFixed(2)}</strong>
          </span>
          {innings.target && (
            <span>
              Target <strong>{innings.target}</strong>
            </span>
          )}
          {chase && (
            <span>
              RRR <strong>{rates.required?.toFixed(2) ?? '–'}</strong>
            </span>
          )}
        </div>
      )}
      {innings && (
        <span className="progress" aria-label="Innings progress">
          <span style={{ '--progress': progress + '%' }} />
        </span>
      )}
      {chase && (
        <div className="chase-meter">
          <div className="spread">
            <strong>Chase meter</strong>
            <span>
              {rates.needed} needed off {rates.remaining}
            </span>
          </div>
          <span className="progress">
            <span style={{ '--progress': chaseMeter + '%' }} />
          </span>
        </div>
      )}
      {resultText({ ...match, result: game?.result }) && game.status !== 'live' && (
        <p className="viewer-result">{resultText({ ...match, result: game?.result })}</p>
      )}
    </div>
  );
}

function lastWicket(game, innings) {
  const last = innings.fallOfWickets.at(-1);
  return (
    displayName(game, last.playerId) +
    ' · ' +
    last.score +
    '/' +
    last.wicket +
    ' (' +
    overText(last.legalBalls, last.ballsPerOver || game.definition?.ballsPerOver) +
    ')'
  );
}

function Scorecard({ game, match }) {
  const [number, setNumber] = useState(null);
  const innings = game.innings.find((item) => item.number === number) || game.innings.at(-1);
  const team = (id) => [match.teamA, match.teamB].find((item) => idOf(item) === id);
  const notBatted = Object.values(innings.batting).filter((row) => row.status === 'waiting');
  const extras = Object.entries(innings.extras);
  return (
    <div className="stack">
      <div className="chip-scroll">
        {game.innings.map((item) => (
          <Chip
            key={item.number}
            selected={item.number === innings.number}
            onClick={() => setNumber(item.number)}
          >
            {team(item.battingTeam)?.shortName} ·{' '}
            {item.isSuperOver ? 'Super Over' : 'Innings ' + item.number}
          </Chip>
        ))}
      </div>
      <div className="card scorecard-table-wrap">
        <table className="scorecard-table">
          <caption>{team(innings.battingTeam)?.name} batting</caption>
          <thead>
            <tr>
              {['Batter', 'R', 'B', '4s', '6s', 'SR'].map((col) => (
                <th key={col} scope="col">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {innings.battingOrder.map((id) => {
              const row = innings.batting[id];
              return (
                <tr key={id}>
                  <th scope="row">
                    {displayName(game, id)}
                    <small>{dismissalText(row, game)}</small>
                  </th>
                  <td>{row.runs}</td>
                  <td>{row.balls}</td>
                  <td>{row.fours}</td>
                  <td>{row.sixes}</td>
                  <td>{strikeRate(row)}</td>
                </tr>
              );
            })}
            <tr>
              <th scope="row">Extras</th>
              <td colSpan={5}>
                {extras.reduce((sum, [, count]) => sum + count, 0)}{' '}
                <small className="extras-row">
                  ({extras.map(([type, count]) => type + ' ' + count).join(', ')})
                </small>
              </td>
            </tr>
            <tr className="scorecard-total">
              <th scope="row">Total</th>
              <td colSpan={5}>
                {innings.runs}/{innings.wickets} ·{' '}
                {overText(innings.legalBalls, innings.ballsPerOver || match.ballsPerOver)} ov
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {notBatted.length > 0 && (
        <div className="card panel stack-sm">
          <strong>Did not bat</strong>
          <p className="caption">
            {notBatted.map((row) => displayName(game, row.playerId)).join(', ')}
          </p>
        </div>
      )}
      {innings.fallOfWickets.length > 0 && (
        <div className="card panel stack-sm">
          <strong>Fall of wickets</strong>
          <div className="inline wrap">
            {innings.fallOfWickets.map((fall) => (
              <Chip key={fall.wicket}>
                {fall.score}/{fall.wicket} {displayName(game, fall.playerId)} (
                {overText(fall.legalBalls, innings.ballsPerOver || match.ballsPerOver)})
              </Chip>
            ))}
          </div>
        </div>
      )}
      <div className="card scorecard-table-wrap">
        <table className="scorecard-table">
          <caption>{team(innings.bowlingTeam)?.name} bowling</caption>
          <thead>
            <tr>
              {['Bowler', 'O', 'M', 'R', 'W', 'Econ'].map((col) => (
                <th key={col} scope="col">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.values(innings.bowling).map((row) => (
              <tr key={row.playerId}>
                <th scope="row">{displayName(game, row.playerId)}</th>
                <td>{overText(row.legalBalls, innings.ballsPerOver || match.ballsPerOver)}</td>
                <td>{row.maidens}</td>
                <td>{row.runs}</td>
                <td>{row.wickets}</td>
                <td>{economy(row, innings.ballsPerOver || match.ballsPerOver)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Commentary({ game }) {
  const [params] = useSearchParams();
  const targetOver = params.get('over');
  const targetBall = params.get('ball');
  const [limit, setLimit] = useState(36);
  const all = game.innings
    .flatMap((innings) =>
      innings.deliveries.map((ball, index) => ({
        ball,
        summary:
          ball.legal &&
          ball.ballInOver === (Number(innings.ballsPerOver || game.definition?.ballsPerOver) || 6)
            ? innings.overSummaries.find((item) => item.over === ball.overNumber + 1)
            : null,
        first: index === 0,
      })),
    )
    .toReversed();
  const targetIdx =
    targetOver !== null
      ? all.findIndex(
          ({ ball }) =>
            String(ball.overNumber) === String(targetOver) &&
            (targetBall === null || String(ball.ballInOver) === String(targetBall)),
        )
      : -1;
  const effectiveLimit = targetIdx >= 0 ? Math.max(limit, targetIdx + 12) : limit;
  useEffect(() => {
    if (targetIdx < 0) return;
    const el = document.querySelector('[data-target-ball="true"]');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [targetIdx]);
  return (
    <div className="stack-sm">
      {all.slice(0, effectiveLimit).map(({ ball, summary, first }, idx) => (
        <div key={ball.id}>
          {summary && (
            <div className="commentary-divider">
              End of over {summary.over} · {summary.runs} {summary.runs === 1 ? 'run' : 'runs'}
              {summary.maiden && ' · Maiden'}
            </div>
          )}
          <motion.article
            initial={{ opacity: 0, y: -7 }}
            animate={{ opacity: 1, y: 0 }}
            data-target-ball={idx === targetIdx ? 'true' : undefined}
            style={
              idx === targetIdx
                ? { borderColor: 'var(--green)', boxShadow: '0 0 0 1px var(--green)' }
                : undefined
            }
            className={
              'card commentary-row ' +
              (ball.isWicket
                ? 'commentary-wicket'
                : [4, 6].includes(ball.runsOffBat)
                  ? 'commentary-boundary'
                  : '')
            }
          >
            <span className="commentary-over">
              {ball.overNumber}.{ball.ballInOver}
            </span>
            <BallChip ball={ball} />
            <p>{ball.commentary}</p>
          </motion.article>
          {first && <p className="commentary-divider">Start of innings {ball.inningsNumber}</p>}
        </div>
      ))}
      {all.length > effectiveLimit && (
        <Button variant="secondary" onClick={() => setLimit(effectiveLimit + 36)}>
          Load earlier deliveries
        </Button>
      )}
    </div>
  );
}

function LeaderboardRuleNote({ match, onClaim }) {
  const eligibility = match?.leaderboardEligibility;
  if (!eligibility) return null;
  const { counts, minOvers, minRegisteredPerSide, hasGuests, reasons } = eligibility;
  const regRule =
    minRegisteredPerSide > 0
      ? ` and at least ${minRegisteredPerSide} registered players per side`
      : '';
  return (
    <div className="card panel stack-sm">
      <div className="spread wrap">
        <span className="inline">
          <Info size={16} className={counts ? 'text-green' : 'muted'} />
          <strong>Why isn’t my match counted?</strong>
        </span>
        {hasGuests && match.status !== 'abandoned' && match.code && (
          <Button variant="ghost" onClick={onClaim}>
            Claim guest stats
          </Button>
        )}
      </div>
      <p className="caption">
        {counts
          ? `Global leaderboards rank public stats matches with at least ${minOvers} overs per innings${regRule}. This match qualifies once completed.`
          : `Excluded from global leaderboards because ${reasons.join(' and ')}. Public stats matches with at least ${minOvers} overs per innings${regRule} qualify.`}
      </p>
      {hasGuests && match.status !== 'abandoned' && (
        <p className="caption">
          Played as a guest? Claim your guest name on this match to link your stats to your profile
          and career totals.
        </p>
      )}
    </div>
  );
}

function MatchInfo({ match, owner, assign, onClaim }) {
  const tossWinner = [match.teamA, match.teamB].find((team) => idOf(team) === match.toss?.wonBy);
  return (
    <div className="card panel stack-sm">
      {[match.teamA, match.teamB].map((team, index) => (
        <Link key={team._id} className="list-row" to={'/team/' + team._id}>
          <TeamMark team={team} alternate={index === 1} />
          <span className="list-row-text">
            <strong>{team.name}</strong>
            <small>{team.city}</small>
          </span>
          <ArrowUpRight size={17} />
        </Link>
      ))}
      <div className="list-row">
        <Calendar size={20} />
        <span className="list-row-text">
          <strong>{formatDate(match.scheduledAt)}</strong>
          <small>Scheduled</small>
        </span>
      </div>
      <div className="list-row">
        <MapPin size={20} />
        <span className="list-row-text">
          <strong>{match.venue}</strong>
          <small>{match.city}</small>
        </span>
        {match.coordinates && (
          <a
            href={
              'https://www.openstreetmap.org/?mlat=' +
              match.coordinates.latitude +
              '&mlon=' +
              match.coordinates.longitude
            }
            target="_blank"
            rel="noreferrer"
            className="button button-ghost"
          >
            <Link2 size={17} /> Map
          </a>
        )}
      </div>
      {tossWinner && (
        <div className="list-row">
          <Play size={19} />
          <span className="list-row-text">
            <strong>
              {tossWinner.name} chose to {match.toss.decision}
            </strong>
            <small>Toss</small>
          </span>
        </div>
      )}
      {match.umpires && (
        <div className="list-row">
          <Check size={19} />
          <span className="list-row-text">
            <strong>{match.umpires}</strong>
            <small>Umpires</small>
          </span>
        </div>
      )}
      <div className="list-row">
        <Users size={20} />
        <span className="list-row-text">
          <strong>
            {match.scorers
              .map((scorer) => scorer?.name)
              .filter(Boolean)
              .join(', ') || 'Club scorer'}
          </strong>
          <small>Scorers</small>
        </span>
        {owner && (
          <Button variant="ghost" onClick={assign}>
            Assign scorer
          </Button>
        )}
      </div>
      <LeaderboardRuleNote match={match} onClaim={onClaim} />
    </div>
  );
}

function downloadCalendar(match, url) {
  const escape = (value) =>
    value.replace(/\\/g, '\\\\').replace(/[,;]/g, '\\$&').replace(/\r?\n/g, '\\n');
  const time = (date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const start = new Date(match.scheduledAt);
  const end = new Date(start.getTime() + Math.max(60, match.oversPerInnings * 9) * 60000);
  const content = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Just Play//Match//EN',
    'BEGIN:VEVENT',
    'UID:' + match._id + '@just-play',
    'DTSTAMP:' + time(new Date()),
    'DTSTART:' + time(start),
    'DTEND:' + time(end),
    'SUMMARY:' + escape(matchTitle(match)),
    'LOCATION:' + escape(match.venue),
    'URL:' + url,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
  const src = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = src;
  a.download = 'just-play-match.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(src), 1200);
}
