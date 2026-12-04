import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarDays,
  Clapperboard,
  Link2,
  Plus,
  Radio,
  Share2,
  Users,
} from 'lucide-react';
import { activeInnings, displayName, overText, runRates } from '@just-play/cricket';
import { api, idOf, matchPath } from '../../api';
import { notifyError, useAuth } from '../../store';
import { resultText, TeamMark } from '../MatchCard';
import { Brand, EmptyState, Skeleton } from '../ui';
import { ShareSheet } from './MatchModals';
import './HeroSection.css';

export function BallCircle({ ball }) {
  let cls = 'jp-ball mono ';
  let text = ball.chip || String(ball.runs ?? 0);
  if (ball.isWicket) {
    cls += 'wicket';
    text = 'W';
  } else if (ball.runsOffBat === 4 || ball.runsOffBat === 6) {
    cls += 'boundary';
    text = String(ball.runsOffBat);
  } else if (ball.legal && ball.runs === 0 && !ball.extraType) {
    cls += 'dot';
    text = '•';
  } else {
    cls += 'regular';
    if (ball.extraType === 'wide') text = 'wd' + (ball.runs > 1 ? '+' + (ball.runs - 1) : '');
    else if (ball.extraType === 'no-ball')
      text = 'nb' + (ball.runs > 1 ? '+' + (ball.runs - 1) : '');
    else if (ball.extraType === 'leg-bye') text = 'lb' + ball.runs;
    else if (ball.extraType === 'bye') text = 'b' + ball.runs;
  }
  return (
    <span className={cls} aria-label={ball.commentary || text}>
      {text}
    </span>
  );
}

function lastFiveOvers(deliveries = [], ballsPerOver = 6) {
  if (!deliveries.length) return '0/0';
  const targetBalls = 5 * (Number(ballsPerOver) || 6);
  let legal = 0;
  let runs = 0;
  let wickets = 0;
  for (let i = deliveries.length - 1; i >= 0; i -= 1) {
    const d = deliveries[i];
    if (d.legal && legal >= targetBalls) break;
    runs += d.runs || 0;
    if (d.isWicket) wickets += 1;
    if (d.legal) legal += 1;
  }
  return `${runs}/${wickets}`;
}

function currentOverBalls(innings, fallbackBpo = 6) {
  if (!innings?.deliveries?.length) return [];
  const bpo = Number(innings.ballsPerOver || fallbackBpo) || 6;
  const balls = innings.legalBalls || 0;
  const overNum =
    innings.needsBowler && balls > 0 && balls % bpo === 0
      ? Math.floor(balls / bpo) - 1
      : Math.floor(balls / bpo);
  return innings.deliveries.filter((d) => d.overNumber === overNum);
}

function topPerformersOfMatch(game) {
  if (!game?.innings?.length) return { topBatter: null, topBowler: null };
  let topBatter = null;
  let topBowler = null;
  for (const inn of game.innings) {
    for (const [pid, b] of Object.entries(inn.batting || {})) {
      if (b.status === 'waiting') continue;
      if (!topBatter || b.runs > topBatter.runs) {
        topBatter = { name: displayName(game, pid), runs: b.runs, balls: b.balls };
      }
    }
    for (const [pid, bw] of Object.entries(inn.bowling || {})) {
      if (
        !topBowler ||
        bw.wickets > topBowler.wickets ||
        (bw.wickets === topBowler.wickets && bw.runs < topBowler.runs)
      ) {
        topBowler = { name: displayName(game, pid), wickets: bw.wickets, runs: bw.runs };
      }
    }
  }
  return { topBatter, topBowler };
}

export function FeaturedMatch({
  match,
  detail,
  mode = 'live',
  loading,
  error,
  onRetry,
  flash = false,
  onBrowseResults,
}) {
  const user = useAuth((state) => state.user);
  const [shareOpen, setShareOpen] = useState(false);
  const [followingOverride, setFollowingOverride] = useState(null);
  const [followersDelta, setFollowersDelta] = useState(0);
  const [followBusy, setFollowBusy] = useState(false);

  if (loading && !match) {
    return <Skeleton className="jp-hero-skeleton" />;
  }
  if (error && !match) {
    return (
      <div className="card jp-hero-card jp-hero-empty">
        <p className="jp-inline-error">{error.message || 'Could not load featured match.'}</p>
        <button type="button" className="jp-btn jp-btn-outline" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }
  if (!match) {
    return (
      <div className="card jp-hero-card jp-hero-empty">
        <EmptyState
          icon={Radio}
          title="No live matches right now"
          detail="Start scoring and your match appears here for everyone."
          action="Score a match"
          to="/score"
          secondaryAction="Browse results"
          onSecondary={onBrowseResults}
        />
      </div>
    );
  }

  const full = detail || match;
  const game = full.state;
  const innings = (game && activeInnings(game)) || full.innings?.at(-1);
  const aId = idOf(full.teamA);
  const bId = idOf(full.teamB);
  const inningsList = game?.innings || full.innings || [];
  const scoreA = inningsList.filter((row) => row.battingTeam === aId).at(-1);
  const scoreB = inningsList.filter((row) => row.battingTeam === bId).at(-1);
  const battingId = innings?.battingTeam;
  const isFirst = !innings?.target;
  const isBreak = full.status === 'innings-break' || game?.status === 'innings-break';
  const bpo = Number(innings?.ballsPerOver || full.ballsPerOver || 6);
  const rates = innings
    ? runRates({ ...innings, limitOvers: full.oversPerInnings, ballsPerOver: bpo })
    : null;
  const battingTeam = battingId === aId ? full.teamA : full.teamB;
  const isResult = mode === 'result' || full.status === 'completed';

  const following = followingOverride ?? Boolean(full.watching);
  const followersCount = Math.max(0, (full.followersCount || 0) + followersDelta);

  async function toggleFollow() {
    if (!user) return (window.location.href = '/login?next=' + encodeURIComponent(matchPath(full)));
    setFollowBusy(true);
    const next = !following;
    setFollowingOverride(next);
    setFollowersDelta((d) => d + (next ? 1 : -1));
    try {
      await api('/matches/' + full._id + '/watch', { method: next ? 'POST' : 'DELETE' });
    } catch (err) {
      setFollowingOverride(!next);
      setFollowersDelta((d) => d + (next ? -1 : 1));
      notifyError(err);
    } finally {
      setFollowBusy(false);
    }
  }

  async function openShare() {
    const url = new URL(full.code ? '/join/' + full.code : matchPath(full), window.location.origin)
      .href;
    if (navigator.share && window.innerWidth < 768) {
      try {
        await navigator.share({
          title: `${full.teamA?.shortName} vs ${full.teamB?.shortName}`,
          text: full.code ? `Join with code ${full.code}` : undefined,
          url,
        });
        return;
      } catch {
        // Fallback to Share sheet
      }
    }
    setShareOpen(true);
  }

  const sides = [
    { team: full.teamA, score: scoreA, batting: !isResult && battingId === aId, alt: false },
    { team: full.teamB, score: scoreB, batting: !isResult && battingId === bId, alt: true },
  ];
  if (!isResult) sides.sort((x, y) => Number(x.batting) - Number(y.batting));

  let equation = null;
  if (isResult) {
    equation = <p className="jp-hero-equation">{resultText(full)}</p>;
  } else if (isBreak && game?.innings?.[0]) {
    equation = (
      <p className="jp-hero-equation">
        Innings break · target <span className="mono">{game.innings[0].runs + 1}</span>
      </p>
    );
  } else if (innings && rates) {
    if (!isFirst && rates.needed !== null) {
      equation = (
        <p className="jp-hero-equation">
          {battingTeam?.shortName || battingTeam?.name} need{' '}
          <span className="mono">{rates.needed}</span> off{' '}
          <span className="mono">{rates.remaining}</span> balls
        </p>
      );
    } else {
      equation = (
        <p className="jp-hero-equation">
          CRR <span className="mono">{rates.current.toFixed(2)}</span> ·{' '}
          {battingTeam?.shortName || battingTeam?.name} batting first
        </p>
      );
    }
  }

  const activeBatters =
    !isResult && game && innings
      ? [innings.striker, innings.nonStriker].filter(Boolean).map((pid) => ({
          id: pid,
          name: displayName(game, pid),
          striker: pid === innings.striker,
          stat: innings.batting?.[pid] || { runs: 0, balls: 0, fours: 0, sixes: 0 },
        }))
      : [];

  const bowlerId = innings?.bowler;
  const bowlerStat = !isResult && bowlerId && innings?.bowling?.[bowlerId];
  const overBalls = !isResult && innings?.deliveries ? currentOverBalls(innings, bpo) : [];
  const { topBatter, topBowler } = isResult
    ? topPerformersOfMatch(game)
    : { topBatter: null, topBowler: null };
  const momentsCount = full.momentsCount || 0;

  return (
    <section className="card jp-hero-card" aria-label="Featured match">
      <div className="jp-hero-head">
        <div className="jp-hero-meta">
          {isResult ? (
            <span className="jp-result-pill">RESULT</span>
          ) : (
            <span className="live-badge">
              <i /> LIVE
            </span>
          )}
          <span className="jp-meta-desc">
            {full.competitionName ? `${full.competitionName} · ` : ''}
            {full.oversPerInnings} overs · {full.venue}
          </span>
        </div>
        <div className="jp-hero-head-actions">
          <span className="jp-viewers mono">
            {followersCount} {followersCount === 1 ? 'follower' : 'followers'}
          </span>
          <button
            type="button"
            className="jp-icon-square"
            aria-label="Share match"
            onClick={openShare}
          >
            <Share2 size={16} strokeWidth={2} />
          </button>
        </div>
      </div>

      <div className="jp-hero-body">
        <div className="jp-hero-scores">
          <div className="jp-hero-teams">
            {sides.map(({ team, score, batting, alt }) => (
              <div
                key={idOf(team) || team?.shortName}
                className={
                  'jp-hero-team-row ' + (batting ? 'batting' : isResult ? 'batting' : 'muted-row')
                }
              >
                <div className="jp-hero-team-left">
                  <TeamMark team={team} alternate={alt} size={batting ? 40 : 34} />
                  <div className="jp-hero-team-name">
                    <strong>{team?.name}</strong>
                    {batting && <span className="jp-batting-pill">BATTING</span>}
                  </div>
                </div>
                <div className={'jp-hero-team-score ' + (batting && flash ? 'score-flash' : '')}>
                  {score ? (
                    <>
                      <span className="mono">
                        {score.runs}/{score.wickets}
                      </span>
                      <small className="mono">
                        ({overText(score.legalBalls, score.ballsPerOver || full.ballsPerOver)})
                      </small>
                    </>
                  ) : (
                    <small className="mono">Yet to bat</small>
                  )}
                </div>
              </div>
            ))}
          </div>

          {equation}

          {!isResult && rates && (
            <div className="jp-stats-strip">
              <div className="jp-stat-cell">
                <span>CRR</span>
                <strong className="mono">{rates.current.toFixed(2)}</strong>
              </div>
              {!isFirst && rates.required !== null && (
                <div className="jp-stat-cell">
                  <span>REQ</span>
                  <strong className="mono">{rates.required.toFixed(2)}</strong>
                </div>
              )}
              <div className="jp-stat-cell">
                <span>P&apos;SHIP</span>
                <strong className="mono">
                  {innings.partnership
                    ? `${innings.partnership.runs} (${innings.partnership.balls})`
                    : '—'}
                </strong>
              </div>
              <div className="jp-stat-cell">
                <span>LAST 5</span>
                <strong className="mono">{lastFiveOvers(innings.deliveries)}</strong>
              </div>
            </div>
          )}
        </div>

        <div className="jp-hero-right-panel">
          {isResult && (topBatter || topBowler) && (
            <div className="jp-mini-table">
              <div className="jp-mini-table-head">
                <span>TOP PERFORMERS</span>
                <span />
              </div>
              {topBatter && (
                <div className="jp-mini-bowler" style={{ borderTop: 0, paddingTop: 0 }}>
                  <span>Top batter · {topBatter.name}</span>
                  <strong className="mono">
                    {topBatter.runs} ({topBatter.balls})
                  </strong>
                </div>
              )}
              {topBowler && (
                <div className="jp-mini-bowler">
                  <span>Top bowler · {topBowler.name}</span>
                  <strong className="mono">
                    {topBowler.wickets}/{topBowler.runs}
                  </strong>
                </div>
              )}
            </div>
          )}

          {activeBatters.length > 0 && (
            <div className="jp-mini-table">
              <div className="jp-mini-table-head">
                <span>BATTER</span>
                <span className="mono">R</span>
                <span className="mono">B</span>
                <span className="mono">4s</span>
                <span className="mono">6s</span>
              </div>
              {activeBatters.map((b) => (
                <div key={b.id} className="jp-mini-table-row">
                  <span className="jp-batter-label">
                    {b.name}
                    {b.striker && <i className="jp-strike-dot" aria-label="On strike" />}
                  </span>
                  <strong className="mono">{b.stat.runs}</strong>
                  <span className="mono">{b.stat.balls}</span>
                  <span className="mono">{b.stat.fours}</span>
                  <span className="mono">{b.stat.sixes}</span>
                </div>
              ))}
              {bowlerStat && (
                <div className="jp-mini-bowler">
                  <span>Bowling: {displayName(game, bowlerId)}</span>
                  <strong className="mono">
                    {overText(bowlerStat.legalBalls, bpo)}-{bowlerStat.maidens}-{bowlerStat.runs}-
                    {bowlerStat.wickets}
                  </strong>
                </div>
              )}
            </div>
          )}

          {overBalls.length > 0 && (
            <div className="jp-over-box">
              <div className="jp-over-head">
                <span className="mono">THIS OVER</span>
                <span className="mono">
                  {overBalls.reduce((sum, item) => sum + (item.runs || 0), 0)} RUNS
                </span>
              </div>
              <div className="jp-over-balls">
                {overBalls.map((ball, index) => (
                  <BallCircle key={ball.id || index} ball={ball} />
                ))}
              </div>
            </div>
          )}

          <div className="jp-hero-ctas">
            <Link to={matchPath(full)} className="jp-btn jp-btn-white">
              Full scorecard <ArrowRight size={15} strokeWidth={2} />
            </Link>
            {!isResult && full.canScore ? (
              <Link to={'/score/' + full._id} className="jp-btn jp-btn-green">
                {full.status === 'upcoming' ? 'Start scoring' : 'Resume scoring'}
              </Link>
            ) : (
              !isResult && (
                <button
                  type="button"
                  className={'jp-btn ' + (following ? 'jp-btn-following' : 'jp-btn-outline')}
                  disabled={followBusy}
                  onClick={toggleFollow}
                >
                  <Bell size={15} strokeWidth={2} /> {following ? 'Following' : 'Follow'}
                </button>
              )
            )}
            {momentsCount > 0 && (
              <Link to={'/moments?matchId=' + full._id} className="jp-btn jp-btn-outline">
                <Clapperboard size={15} strokeWidth={2} /> Moments from this match
              </Link>
            )}
          </div>
        </div>
      </div>

      {shareOpen && (
        <ShareSheet
          title={`${full.teamA?.shortName} vs ${full.teamB?.shortName}`}
          code={full.code}
          url={
            new URL(full.code ? '/join/' + full.code : matchPath(full), window.location.origin).href
          }
          onClose={() => setShareOpen(false)}
        />
      )}
    </section>
  );
}

export function ActionPanel({ onJoinCode }) {
  const [rawCode, setRawCode] = useState('');
  const cleanCode = rawCode.replace(/\s+/g, '').toUpperCase().slice(0, 6);
  const validCode = /^[A-HJ-NP-Z2-9]{6}$/.test(cleanCode);

  function submitJoin(event) {
    event.preventDefault();
    if (!validCode) return;
    onJoinCode(cleanCode);
  }

  return (
    <aside className="jp-action-panel" aria-label="Quick actions">
      <Link to="/score" className="jp-score-cta card-link">
        <div className="jp-score-cta-top">
          <span className="jp-score-plus" aria-hidden="true">
            <Plus size={20} strokeWidth={2.4} />
          </span>
          <ArrowUpRight size={20} strokeWidth={2} />
        </div>
        <div className="jp-score-cta-copy">
          <h2>Score a match</h2>
          <p>Live ball-by-ball · share a link, anyone can follow</p>
        </div>
        <span className="jp-score-watermark" aria-hidden="true">
          <Brand markOnly />
        </span>
      </Link>

      <div className="card jp-join-card">
        <div className="jp-join-head">
          <Link2 size={15} strokeWidth={2} />
          <span>Join a match</span>
        </div>
        <form className="jp-join-form" onSubmit={submitJoin}>
          <label htmlFor="join-match-input" className="sr-only">
            Enter match code
          </label>
          <input
            id="join-match-input"
            type="text"
            placeholder="JP4K2Q"
            maxLength={8}
            value={cleanCode}
            onChange={(event) => setRawCode(event.target.value)}
            autoCapitalize="characters"
            spellCheck={false}
          />
          <button type="submit" className="jp-btn jp-btn-white" disabled={!validCode}>
            Join
          </button>
        </form>
        <p className="caption">Ask the scorer for the 6-character code, or open their link.</p>
      </div>

      <div className="jp-mini-actions">
        <Link to="/score?schedule=1" className="card card-link jp-mini-action">
          <CalendarDays size={17} strokeWidth={2} />
          <strong>Schedule a match</strong>
          <small>Plan upcoming fixtures</small>
        </Link>
        <Link to="/teams/mine" className="card card-link jp-mini-action">
          <Users size={17} strokeWidth={2} />
          <strong>My teams</strong>
          <small>Squads &amp; invites</small>
        </Link>
      </div>
    </aside>
  );
}
