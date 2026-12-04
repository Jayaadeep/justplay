import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, HelpCircle, ShieldCheck, Trophy, UserCheck, X } from 'lucide-react';
import { api } from '../../api';
import { notify, notifyError } from '../../store';
import { formatDate } from '../MatchCard';
import { Avatar, Button, Sheet, Skeleton } from '../ui';
import './SidebarWidgets.css';

const periodLabels = {
  week: 'This week',
  month: 'This month',
  all: 'All time',
};

export function ClaimStats({ items = [], loading, error, onRetry, onChanged }) {
  const [busyKey, setBusyKey] = useState('');

  if (!loading && !error && !items.length) return null;

  async function act(item, kind) {
    const key = `${item.matchId}:${item.playerId}`;
    setBusyKey(key);
    try {
      await api(kind === 'claim' ? '/claims' : '/claims/dismiss', {
        method: 'POST',
        body: { matchId: item.matchId, playerId: item.playerId },
      });
      notify(kind === 'claim' ? 'Claim request sent to scorer' : 'Suggestion dismissed');
      onChanged?.();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey('');
    }
  }

  return (
    <section className="card jp-side-card stack" aria-label="Claim your stats">
      <div className="jp-side-head">
        <h2 className="inline">
          <UserCheck size={16} strokeWidth={2} className="text-green" />
          Claim your stats
        </h2>
        <span className="jp-count-pill mono">{items.length}</span>
      </div>

      {loading ? (
        <Skeleton className="jp-side-skeleton" />
      ) : error ? (
        <div className="jp-section-error-inline">
          <p>{error.message || 'Could not load claim suggestions.'}</p>
          <button type="button" className="jp-btn jp-btn-outline" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : (
        <div className="jp-action-list">
          {items.map((item) => {
            const key = `${item.matchId}:${item.playerId}`;
            const busy = busyKey === key;
            const matchTitle =
              item.match?.title ||
              `${item.match?.teamA?.shortName || 'T1'} vs ${item.match?.teamB?.shortName || 'T2'}`;
            return (
              <div key={key} className="jp-claim-item">
                <div className="jp-claim-copy">
                  <strong>
                    {item.guestName}{' '}
                    {item.teamShortName ? (
                      <span className="jp-mini-chip">{item.teamShortName}</span>
                    ) : null}
                  </strong>
                  <small>
                    {matchTitle} ·{' '}
                    <span className="mono">
                      {item.runs} runs, {item.wickets} wkts
                    </span>
                  </small>
                </div>
                <div className="jp-inline-actions">
                  <button
                    type="button"
                    className="jp-btn jp-btn-green jp-btn-xs"
                    disabled={busy}
                    onClick={() => act(item, 'claim')}
                  >
                    Claim
                  </button>
                  <button
                    type="button"
                    className="jp-btn jp-btn-outline jp-btn-xs"
                    disabled={busy}
                    onClick={() => act(item, 'dismiss')}
                  >
                    Not me
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function PendingRequests({ items = [], loading, error, onRetry, onChanged }) {
  const [busyId, setBusyId] = useState('');

  if (!loading && !error && !items.length) return null;

  async function resolveRequest(id, action) {
    setBusyId(id);
    try {
      await api(`/requests/${id}/${action}`, { method: 'POST' });
      notify(action === 'approve' ? 'Request approved' : 'Request declined');
      onChanged?.();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId('');
    }
  }

  return (
    <section className="card jp-side-card stack" aria-label="Pending match requests">
      <div className="jp-side-head">
        <h2 className="inline">
          <ShieldCheck size={16} strokeWidth={2} className="text-green" />
          Pending requests
        </h2>
        <span className="jp-count-pill mono">{items.length}</span>
      </div>

      {loading ? (
        <Skeleton className="jp-side-skeleton" />
      ) : error ? (
        <div className="jp-section-error-inline">
          <p>{error.message || 'Could not load pending requests.'}</p>
          <button type="button" className="jp-btn jp-btn-outline" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : (
        <div className="jp-action-list">
          {items.map((req) => {
            const busy = busyId === req._id;
            const matchName =
              req.matchId?.title ||
              `${req.matchId?.teamA?.shortName || ''} vs ${req.matchId?.teamB?.shortName || ''}`.trim() ||
              'Match';
            const roleDetail =
              req.type === 'coscorer'
                ? 'wants co-scorer access'
                : req.type === 'claim'
                  ? `wants to claim ${req.guestName || 'guest stats'}`
                  : `wants to join ${req.teamId?.shortName || req.teamId?.name || 'team'}`;
            return (
              <div key={req._id} className="jp-req-item">
                <Avatar person={req.userId} size={30} />
                <div className="jp-claim-copy">
                  <strong>{req.userId?.name || 'Player'}</strong>
                  <small>
                    {roleDetail} in {matchName}
                  </small>
                </div>
                <div className="jp-inline-actions">
                  <button
                    type="button"
                    className="jp-icon-square green"
                    aria-label="Approve request"
                    disabled={busy}
                    onClick={() => resolveRequest(req._id, 'approve')}
                  >
                    <Check size={15} strokeWidth={2} />
                  </button>
                  <button
                    type="button"
                    className="jp-icon-square"
                    aria-label="Decline request"
                    disabled={busy}
                    onClick={() => resolveRequest(req._id, 'reject')}
                  >
                    <X size={15} strokeWidth={2} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function TopPerformers({
  metric,
  onMetric,
  period,
  actualPeriod,
  onPeriod,
  scope,
  onScope,
  city,
  items = [],
  me,
  user,
  loading,
  error,
  onRetry,
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  const maxVal = items[0]?.value || 1;
  const shownPeriod = actualPeriod || period;
  const periodLabel = periodLabels[shownPeriod] || 'This week';
  const fallbackNote =
    actualPeriod && period !== actualPeriod
      ? `${periodLabel} (no matches ${periodLabels[period]?.toLowerCase() || 'yet'})`
      : periodLabel;

  return (
    <section className="card jp-side-card stack" aria-label="Top performers">
      <div className="jp-side-head">
        <div>
          <div className="jp-title-with-help">
            <h2 className="inline">
              <Trophy size={16} strokeWidth={2} className="text-green" />
              Top performers
            </h2>
            <button
              type="button"
              className="jp-help-btn"
              aria-label="How rankings work"
              aria-expanded={infoOpen}
              onClick={() => setInfoOpen((v) => !v)}
            >
              <HelpCircle size={15} strokeWidth={2} />
            </button>
          </div>
          <p className="jp-side-sub">
            {fallbackNote}
            {scope === 'near' && city ? ` · ${city}` : ''}
          </p>
        </div>
        <div className="jp-seg-tabs compact" role="tablist" aria-label="Leaderboard metric">
          <button
            type="button"
            role="tab"
            aria-selected={metric === 'runs'}
            className={metric === 'runs' ? 'active' : ''}
            onClick={() => onMetric('runs')}
          >
            Runs
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={metric === 'wickets'}
            className={metric === 'wickets' ? 'active' : ''}
            onClick={() => onMetric('wickets')}
          >
            Wickets
          </button>
        </div>
      </div>

      {infoOpen && (
        <div className="jp-info-popover" role="note">
          <p>
            Rankings count completed matches marked for stats. Ties break by strike rate and fewer
            innings for runs, or better economy and fewer runs conceded for wickets. Unclaimed
            players appear with a Guest tag.
          </p>
        </div>
      )}

      <div className="jp-leader-controls">
        <select
          className="jp-compact-select"
          aria-label="Leaderboard period"
          value={period}
          onChange={(e) => onPeriod(e.target.value)}
        >
          <option value="week">This week</option>
          <option value="month">This month</option>
          <option value="all">All time</option>
        </select>

        {city && (
          <div className="jp-seg-tabs compact" role="tablist" aria-label="Leaderboard scope">
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'near'}
              className={scope === 'near' ? 'active' : ''}
              onClick={() => onScope('near')}
            >
              Near me
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'all'}
              className={scope === 'all' ? 'active' : ''}
              onClick={() => onScope('all')}
            >
              Everywhere
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <Skeleton className="jp-side-skeleton" />
      ) : error ? (
        <div className="jp-section-error-inline">
          <p>{error.message || 'Could not load performers.'}</p>
          <button type="button" className="jp-btn jp-btn-outline" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : items.length ? (
        <div className="jp-leader-list">
          {items.map((row, index) => {
            const pct = Math.max(8, Math.round((row.value / maxVal) * 100));
            const inner = (
              <>
                <span className="jp-leader-rank mono">{row.rank || index + 1}</span>
                <Avatar person={row.user} size={30} ring={index === 0} />
                <div className="jp-leader-mid">
                  <div className="jp-leader-name-row">
                    <span className="jp-leader-name-wrap">
                      <strong>{row.user?.name || 'Player'}</strong>
                      {row.isGuest && <span className="jp-guest-tag">Guest</span>}
                    </span>
                    <span className="jp-leader-val mono">{row.value}</span>
                  </div>
                  <div className="jp-leader-meta mono">
                    {row.teamShortName ? `${row.teamShortName} · ` : ''}
                    {row.matches || 1} {row.matches === 1 ? 'match' : 'matches'}
                  </div>
                  <span className="jp-leader-bar">
                    <span style={{ width: pct + '%' }} />
                  </span>
                </div>
              </>
            );
            if (row.isGuest || !row.user?.username) {
              return (
                <div
                  key={row._id}
                  className={'jp-leader-row static ' + (index === 0 ? 'first' : '')}
                >
                  {inner}
                </div>
              );
            }
            return (
              <Link
                key={row._id}
                to={'/player/' + row.user.username}
                className={'jp-leader-row ' + (index === 0 ? 'first' : '')}
              >
                {inner}
              </Link>
            );
          })}
          {user && me && (
            <Link to="/profile" className="jp-leader-you">
              <span className="jp-leader-rank mono">{me.rank ? `#${me.rank}` : '—'}</span>
              <Avatar person={user} size={28} ring />
              <span className="jp-leader-you-copy">
                <strong>You</strong>
                <small>{me.rank ? `${periodLabel} rank` : 'Score a match to rank'}</small>
              </span>
              <strong className="jp-leader-val mono">{me.value ?? 0}</strong>
            </Link>
          )}
        </div>
      ) : (
        <div className="jp-side-empty">
          <p>No completed match stats in this period yet.</p>
          <Link to="/score" className="jp-text-link">
            Score a match →
          </Link>
        </div>
      )}

      <Link to="/leaderboards" className="jp-side-foot-link">
        See full leaderboard →
      </Link>
    </section>
  );
}

export function YourStats({ stats, range, onRange, user, loading, error, onRetry }) {
  if (!user) return null;

  const data = stats || {
    matches: 0,
    runs: 0,
    wickets: 0,
    highest: 0,
    strikeRate: 0,
    best: '—',
  };
  const tiles = [
    ['Matches', data.matches ?? 0],
    ['Runs', data.runs ?? 0],
    ['Wickets', data.wickets ?? 0],
    ['Highest', data.highest ?? 0],
    ['Strike rate', Number(data.strikeRate || 0).toFixed(1)],
    ['Best bowling', data.best || '—'],
  ];

  return (
    <section className="card jp-side-card stack" aria-label="Your stats">
      <div className="jp-side-head">
        <h2>Your stats</h2>
        <div className="jp-seg-tabs compact" role="tablist" aria-label="Stats range">
          <button
            type="button"
            role="tab"
            aria-selected={range === 'season'}
            className={range === 'season' ? 'active' : ''}
            onClick={() => onRange('season')}
          >
            This season
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={range === 'all'}
            className={range === 'all' ? 'active' : ''}
            onClick={() => onRange('all')}
          >
            All time
          </button>
        </div>
      </div>

      {loading ? (
        <Skeleton className="jp-side-skeleton" />
      ) : error ? (
        <div className="jp-section-error-inline">
          <p>{error.message || 'Could not load your stats.'}</p>
          <button type="button" className="jp-btn jp-btn-outline" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : !data.matches ? (
        <div className="jp-side-empty">
          <p>No recorded matches yet.</p>
          <div className="jp-side-empty-actions">
            <Link to="/score" className="jp-text-link">
              Score a match
            </Link>
            <Link to="/matches" className="jp-text-link">
              Browse matches →
            </Link>
          </div>
        </div>
      ) : (
        <div className="jp-stats-grid-6">
          {tiles.map(([label, value]) => (
            <div key={label} className="jp-week-tile">
              <strong className="mono">{value}</strong>
              <small>{label}</small>
            </div>
          ))}
        </div>
      )}

      <Link to="/profile" className="jp-side-foot-link">
        View profile →
      </Link>
    </section>
  );
}

function tournamentBadge(item) {
  if (item.status === 'Live') return { label: 'Live', cls: 'live' };
  if (item.status === 'Completed' || item.status === 'completed')
    return { label: 'Completed', cls: 'done' };
  if (item.registrationOpen || item.status === 'Register')
    return { label: 'Register', cls: 'register' };
  if (item.status === 'Ongoing') return { label: 'Ongoing', cls: 'ongoing' };
  return { label: 'Upcoming', cls: 'upcoming' };
}

export function TournamentsList({ items = [], user, loading, error, onRetry, onRegistered }) {
  const [registerTarget, setRegisterTarget] = useState(null);
  const [myTeams, setMyTeams] = useState([]);
  const [teamsLoading, setTeamsLoading] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function openRegister(item, event) {
    event.preventDefault();
    event.stopPropagation();
    if (!user) {
      notifyError(new Error('Sign in to register a team.'));
      return;
    }
    setRegisterTarget(item);
    setSelectedTeam('');
    setTeamsLoading(true);
    try {
      const teams = await api('/teams/mine');
      const existing = new Set((item.teams || []).map((t) => String(t._id || t)));
      const eligible = (teams || []).filter((t) => !existing.has(String(t._id)));
      setMyTeams(eligible);
      if (eligible[0]) setSelectedTeam(eligible[0]._id);
    } catch (err) {
      notifyError(err);
      setMyTeams([]);
    } finally {
      setTeamsLoading(false);
    }
  }

  async function submitRegister(event) {
    event.preventDefault();
    if (!registerTarget || !selectedTeam) return;
    setSubmitting(true);
    try {
      await api(`/tournaments/${registerTarget._id}/register`, {
        method: 'POST',
        body: { teamId: selectedTeam },
      });
      notify('Team registered');
      setRegisterTarget(null);
      onRegistered?.();
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="card jp-side-card stack" aria-label="Tournaments">
      <div className="jp-side-head">
        <h2>Tournaments</h2>
        <Link to="/tournaments" className="jp-text-link">
          See all →
        </Link>
      </div>

      {loading ? (
        <Skeleton className="jp-side-skeleton" />
      ) : error ? (
        <div className="jp-section-error-inline">
          <p>{error.message || 'Could not load tournaments.'}</p>
          <button type="button" className="jp-btn jp-btn-outline" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : items.length ? (
        <div className="jp-tourn-list">
          {items.map((item) => {
            const badge = tournamentBadge(item);
            const canReg = item.registrationOpen && badge.label === 'Register';
            return (
              <div key={item._id} className="jp-tourn-row-wrap">
                <Link to={'/tournament/' + item._id} className="jp-tourn-row">
                  <span className="jp-tourn-icon" aria-hidden="true">
                    <Trophy size={16} strokeWidth={2} />
                  </span>
                  <span className="jp-tourn-copy">
                    <strong>{item.name}</strong>
                    <small>
                      <span className="mono">{item.teams?.length || 0}</span> teams ·{' '}
                      {item.format || `${item.oversPerInnings || 20} overs`}
                      {item.city ? ` · ${item.city}` : ''}
                      {item.startDate ? ` · ${formatDate(item.startDate)}` : ''}
                    </small>
                  </span>
                  <span className={'jp-tourn-status ' + badge.cls}>{badge.label}</span>
                </Link>
                {canReg && (
                  <button
                    type="button"
                    className="jp-btn jp-btn-outline jp-btn-xs jp-tourn-reg-btn"
                    onClick={(e) => openRegister(item, e)}
                  >
                    Register team
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="jp-side-empty">
          <p>No tournaments scheduled yet.</p>
          <Link to="/tournaments" className="jp-text-link">
            Create tournament →
          </Link>
        </div>
      )}

      {registerTarget && (
        <Sheet
          title={`Register for ${registerTarget.name}`}
          onClose={() => setRegisterTarget(null)}
        >
          {teamsLoading ? (
            <Skeleton className="jp-side-skeleton" />
          ) : !myTeams.length ? (
            <div className="stack">
              <p className="muted">
                You don&apos;t have an eligible team to register yet. Create a team first.
              </p>
              <Link
                to="/teams/mine"
                className="jp-btn jp-btn-green"
                onClick={() => setRegisterTarget(null)}
              >
                Go to My teams
              </Link>
            </div>
          ) : (
            <form className="stack" onSubmit={submitRegister}>
              <label className="jp-field-label" htmlFor="jp-tourn-team">
                Choose team
              </label>
              <select
                id="jp-tourn-team"
                className="jp-input"
                value={selectedTeam}
                onChange={(e) => setSelectedTeam(e.target.value)}
              >
                {myTeams.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} ({t.shortName})
                  </option>
                ))}
              </select>
              <Button type="submit" disabled={submitting || !selectedTeam}>
                {submitting ? 'Registering...' : 'Register team'}
              </Button>
            </form>
          )}
        </Sheet>
      )}
    </section>
  );
}
