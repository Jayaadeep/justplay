import { useState } from 'react';
import { UserCheck } from 'lucide-react';
import { api } from '@/api/apiClient';
import { notify, notifyError } from '@/stores/uiStore';
import { Skeleton } from '@/components/ui';
import './ClaimStatsCard.css';

export function ClaimStatsCard({ items = [], loading, error, onRetry, onChanged }) {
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
