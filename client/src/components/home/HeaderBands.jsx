import { Link } from 'react-router-dom';
import { formatDate } from '../MatchCard';
import './HeaderBands.css';

export function LiveTicker({ matches = [] }) {
  if (!matches.length) return null;
  return (
    <div className="jp-ticker" role="region" aria-label="Live scores ticker">
      <div className="jp-ticker-inner">
        <span className="jp-ticker-label">
          <i aria-hidden="true" />
          LIVE NOW
        </span>
        <div className="jp-ticker-scroll">
          {matches.map((match) => {
            const innings = match.innings || [];
            const current = innings.at(-1);
            const aId = String(match.teamA?._id || match.teamA);
            const bId = String(match.teamB?._id || match.teamB);
            const scoreA = innings.filter((row) => row.battingTeam === aId).at(-1);
            const scoreB = innings.filter((row) => row.battingTeam === bId).at(-1);
            const aBatting = current?.battingTeam === aId;
            const bBatting = current?.battingTeam === bId;
            const fmtScore = (score) => (score ? `${score.runs}/${score.wickets}` : 'YTB');
            return (
              <Link key={match._id} to={'/match/' + match._id} className="jp-ticker-chip">
                <span className="jp-scope-tag">
                  {match.type === 'international' ? 'INTL' : 'LOCAL'}
                </span>
                <span className={aBatting ? 'jp-ticker-team active' : 'jp-ticker-team'}>
                  {match.teamA?.shortName} <span className="mono">{fmtScore(scoreA)}</span>
                </span>
                <span className="jp-ticker-sep">·</span>
                <span className={bBatting ? 'jp-ticker-team active' : 'jp-ticker-team'}>
                  {match.teamB?.shortName} <span className="mono">{fmtScore(scoreB)}</span>
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function Greeting({ user, attention, liveCount = 0, nearMeCount = 0 }) {
  const hours = new Date().getHours();
  const salutation = hours < 12 ? 'Good morning' : hours < 17 ? 'Good afternoon' : 'Good evening';
  const dateText = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
    .format(new Date())
    .toUpperCase();

  if (!user) {
    return (
      <div className="jp-greeting">
        <p className="jp-greeting-kicker mono">{dateText}</p>
        <h1 className="jp-greeting-title">
          Score your cricket live<span className="jp-greeting-dot">.</span>
        </h1>
        <p className="jp-greeting-sub">
          Ball-by-ball scoring, live scorecards and leaderboards for every match.
        </p>
        <div className="jp-loggedout-ctas">
          <Link to="/register" className="jp-btn jp-btn-green">
            Sign up free
          </Link>
          <Link to="/matches?status=live" className="jp-btn jp-btn-outline">
            Watch live matches
          </Link>
        </div>
      </div>
    );
  }

  let attentionNode = null;
  if (attention?.kind === 'resume' && attention.match) {
    attentionNode = (
      <p className="jp-greeting-sub">
        You have a match in progress —{' '}
        <Link to={'/score/' + attention.match._id} className="jp-inline-link">
          Resume scoring
        </Link>
      </p>
    );
  } else if (attention?.kind === 'requests' && attention.count > 0) {
    attentionNode = (
      <p className="jp-greeting-sub">
        <a href="#pending-requests" className="jp-inline-link">
          {attention.count} {attention.count === 1 ? 'player is' : 'players are'} waiting to join
          your match
        </a>
      </p>
    );
  } else if (attention?.kind === 'upcoming' && attention.match) {
    const m = attention.match;
    const when = formatDate(m.scheduledAt, {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
    attentionNode = (
      <p className="jp-greeting-sub">
        Your next match:{' '}
        <Link to={'/match/' + m._id} className="jp-inline-link">
          {when} {m.teamA?.shortName} vs {m.teamB?.shortName}
        </Link>
      </p>
    );
  } else if (nearMeCount > 0 || liveCount > 0) {
    const count = nearMeCount > 0 ? nearMeCount : liveCount;
    attentionNode = (
      <p className="jp-greeting-sub">
        <span className="mono">{count}</span> {count === 1 ? 'match' : 'matches'} live{' '}
        {nearMeCount > 0 ? `near you` : 'right now'}
      </p>
    );
  } else {
    attentionNode = (
      <p className="jp-greeting-sub">
        No matches live right now —{' '}
        <Link to="/score" className="jp-inline-link">
          start one
        </Link>
      </p>
    );
  }

  return (
    <div className="jp-greeting">
      <p className="jp-greeting-kicker mono">
        {dateText}
        {user.city ? (
          ' · ' + user.city.toUpperCase()
        ) : (
          <>
            {' · '}
            <Link to="/settings" className="jp-inline-link">
              Set your city
            </Link>
          </>
        )}
      </p>
      <h1 className="jp-greeting-title">
        {salutation}, {user.name.split(' ')[0]}
        <span className="jp-greeting-dot">.</span>
      </h1>
      {attentionNode}
    </div>
  );
}
