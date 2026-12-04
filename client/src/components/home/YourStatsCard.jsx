import { Link } from 'react-router-dom';
import { Skeleton } from '@/components/ui';
import './YourStatsCard.css';

export function YourStatsCard({ stats, range, onRange, user, loading, error, onRetry }) {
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
