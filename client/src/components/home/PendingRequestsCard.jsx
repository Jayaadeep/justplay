import { useState } from 'react';
import { Check, ShieldCheck, X } from 'lucide-react';
import { api } from '@/api/apiClient';
import { notify, notifyError } from '@/stores/uiStore';
import { Avatar, Skeleton } from '@/components/ui';
import './PendingRequestsCard.css';

export function PendingRequestsCard({ items = [], loading, error, onRetry, onChanged }) {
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
