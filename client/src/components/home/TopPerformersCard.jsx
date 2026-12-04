import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HelpCircle, Trophy } from 'lucide-react';
import { Avatar, Skeleton } from '@/components/ui';
import './TopPerformersCard.css';

const periodLabels = {
  week: 'This week',
  month: 'This month',
  all: 'All time',
};

export function TopPerformersCard({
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
