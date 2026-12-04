import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, CalendarDays, CheckCircle2, Radio } from 'lucide-react';
import { api, idOf, matchPath } from '@/api/apiClient';
import { useAuth } from '@/stores/authStore';
import { notify, notifyError } from '@/stores/uiStore';
import { formatDate, overs, resultText, TeamMark } from '@/components/matches/MatchCard';
import { EmptyState, Skeleton } from '@/components/ui';
import './MatchCenter.css';

const tabs = [
  ['live', 'Live'],
  ['upcoming', 'Upcoming'],
  ['completed', 'Results'],
];

function cardFooterNote(match) {
  const result = resultText(match);
  if (result) return { text: result, tone: 'result' };
  const innings = match.innings || [];
  const current = innings.at(-1);
  if (current?.target && ['live', 'innings-break'].includes(match.status)) {
    const bpo = Number(current.ballsPerOver || match.ballsPerOver || 6);
    const needed = Math.max(0, current.target - (current.runs || 0));
    const left = Math.max(0, (match.oversPerInnings || 0) * bpo - (current.legalBalls || 0));
    const batting = [match.teamA, match.teamB].find((t) => idOf(t) === current.battingTeam);
    return {
      text: `${batting?.shortName || batting?.name || 'Team'} need ${needed} off ${left}`,
      tone: 'chase',
    };
  }
  if (['live', 'innings-break'].includes(match.status) && current?.legalBalls > 0) {
    const bpo = Number(current.ballsPerOver || match.ballsPerOver || 6);
    const crr = ((current.runs * bpo) / current.legalBalls).toFixed(2);
    return { text: `CRR ${crr} · ${match.venue}`, tone: 'chase' };
  }
  if (match.status === 'upcoming') {
    return {
      text: `${formatDate(match.scheduledAt)} · ${match.venue}`,
      tone: 'muted',
    };
  }
  return {
    text: `${match.oversPerInnings} overs · ${match.venue}`,
    tone: 'muted',
  };
}

export function MatchCenterCard({ match }) {
  const user = useAuth((state) => state.user);
  const navigate = useNavigate();
  const [watching, setWatching] = useState(null);
  const [busy, setBusy] = useState(false);

  const live = ['live', 'innings-break'].includes(match.status);
  const upcoming = match.status === 'upcoming';
  const innings = match.innings || [];
  const current = innings.at(-1);
  const winnerId = match.result?.winner;
  const note = cardFooterNote(match);
  const reminded = watching ?? Boolean(match.watching);

  async function toggleReminder(event) {
    event.preventDefault();
    event.stopPropagation();
    if (!user) return navigate('/login?next=' + encodeURIComponent(matchPath(match)));
    setBusy(true);
    const next = !reminded;
    setWatching(next);
    try {
      await api('/matches/' + match._id + '/watch', { method: next ? 'POST' : 'DELETE' });
      notify(next ? 'Reminder set' : 'Reminder removed');
    } catch (err) {
      setWatching(!next);
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Link to={matchPath(match)} className="card card-link jp-mc-card">
      <div className="jp-mc-card-head">
        <div className="jp-mc-head-left">
          <span className="jp-scope-tag">{match.type === 'international' ? 'INTL' : 'LOCAL'}</span>
          <span className="jp-mc-comp">{match.competitionName || 'Friendly'}</span>
        </div>
        {live && <span className="jp-live-dot" aria-label="Live" />}
        {upcoming && (
          <button
            type="button"
            className={'jp-remind-btn ' + (reminded ? 'active' : '')}
            aria-label={reminded ? 'Remove reminder' : 'Remind me'}
            disabled={busy}
            onClick={toggleReminder}
          >
            <Bell size={14} strokeWidth={2} fill={reminded ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>

      <div className="jp-mc-teams">
        {[match.teamA, match.teamB].map((team, idx) => {
          const teamId = idOf(team);
          const score = innings.filter((row) => row.battingTeam === teamId).at(-1);
          const highlight = live
            ? current?.battingTeam === teamId
            : winnerId
              ? winnerId === teamId
              : idx === 0;
          return (
            <div key={teamId || idx} className={'jp-mc-team ' + (highlight ? 'active' : '')}>
              <TeamMark team={team} alternate={idx === 1} size={30} />
              <span className="jp-mc-name">{team?.name}</span>
              {score ? (
                <span className="jp-mc-score mono">
                  {score.runs}/{score.wickets}{' '}
                  <small className="jp-mc-ov">
                    ({overs(score.legalBalls, score.ballsPerOver || match.ballsPerOver)})
                  </small>
                </span>
              ) : (
                <span className="jp-mc-score mono muted-score">{live ? 'YTB' : '—'}</span>
              )}
            </div>
          );
        })}
      </div>

      <div className={'jp-mc-foot ' + note.tone}>{note.text}</div>
    </Link>
  );
}

export function MatchCenter({
  tab,
  onTab,
  scope,
  onScope,
  counts,
  matches = [],
  loading,
  error,
  onRetry,
  hasCity,
}) {
  const tabCounts = {
    live: counts?.live || 0,
    upcoming: counts?.upcoming || 0,
    completed: counts?.completed || 0,
  };

  const emptyConfig =
    scope !== 'all'
      ? {
          icon: Radio,
          title: 'No matches for this filter',
          action: 'Show all',
          onAction: () => onScope('all'),
        }
      : {
          live: {
            icon: Radio,
            title: 'No live matches — Score a match',
            action: 'Score a match',
            to: '/score',
          },
          upcoming: {
            icon: CalendarDays,
            title: 'Nothing scheduled — Schedule a match',
            action: 'Schedule a match',
            to: '/score?schedule=1',
          },
          completed: {
            icon: CheckCircle2,
            title: 'No results yet — finished matches appear here',
          },
        }[tab];

  return (
    <section className="jp-match-center stack" aria-label="Match Center">
      <div className="jp-mc-header">
        <h2>Match Center</h2>
        <div className="jp-seg-tabs" role="tablist" aria-label="Match status">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={tab === key ? 'active' : ''}
              onClick={() => onTab(key)}
            >
              <span>{label}</span>
              {tabCounts[key] > 0 && <span className="jp-seg-count mono">{tabCounts[key]}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="jp-filter-chips">
        <button
          type="button"
          className={'jp-filter-chip ' + (scope === 'all' ? 'active' : '')}
          onClick={() => onScope('all')}
        >
          All
        </button>
        {hasCity ? (
          <button
            type="button"
            className={'jp-filter-chip ' + (scope === 'near' ? 'active' : '')}
            onClick={() => onScope('near')}
          >
            Near me
          </button>
        ) : (
          <Link to="/settings" className="jp-filter-chip">
            Set your city
          </Link>
        )}
        <button
          type="button"
          className={'jp-filter-chip ' + (scope === 'mine' ? 'active' : '')}
          onClick={() => onScope('mine')}
        >
          My matches
        </button>
      </div>

      {loading ? (
        <div className="jp-mc-grid">
          <Skeleton className="jp-mc-skeleton" />
          <Skeleton className="jp-mc-skeleton" />
          <Skeleton className="jp-mc-skeleton" />
        </div>
      ) : error ? (
        <div className="card jp-section-error">
          <p>{error.message || 'Could not load matches.'}</p>
          <button type="button" className="jp-btn jp-btn-outline" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : matches.length ? (
        <>
          <div className="jp-mc-grid">
            {matches.map((match) => (
              <MatchCenterCard key={match._id} match={match} />
            ))}
          </div>
          <Link to={`/matches?tab=${tab}&filter=${scope}`} className="jp-text-link">
            See all matches →
          </Link>
        </>
      ) : (
        <EmptyState {...emptyConfig} />
      )}
    </section>
  );
}
