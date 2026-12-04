import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Eye, EyeOff, Flag, ShieldAlert, Trash2 } from 'lucide-react';
import { api } from '@/api/apiClient';
import { formatDate } from '@/components/matches/MatchCard';
import {
  Avatar,
  Button,
  Chip,
  EmptyState,
  ErrorState,
  PageHeading,
  PageSkeleton,
} from '@/components/ui';
import { useResource } from '@/hooks/useResource';
import { useAuth } from '@/stores/authStore';
import { notify, notifyError } from '@/stores/uiStore';

export default function AdminPage() {
  const user = useAuth((state) => state.user);
  const reports = useResource(user?.isAdmin ? '/admin/reports?limit=50' : null, []);
  const [busyId, setBusyId] = useState('');

  if (!user?.isAdmin) {
    return (
      <div className="page page-narrow stack">
        <PageHeading title="Moderation" back="/" />
        <ErrorState error={new Error('Admin access is required to view moderation reports.')} />
      </div>
    );
  }

  async function toggleHide(moment) {
    setBusyId(moment._id);
    try {
      const nextHidden = !moment.isHidden;
      await api('/admin/moments/' + moment._id + '/hide', {
        method: 'POST',
        body: { hidden: nextHidden },
      });
      notify(nextHidden ? 'Moment hidden from feeds' : 'Moment restored to feeds');
      reports.reload();
    } catch (error) {
      notifyError(error);
    } finally {
      setBusyId('');
    }
  }

  async function dismissReports(momentId) {
    setBusyId(momentId);
    try {
      await api('/admin/moments/' + momentId + '/dismiss', { method: 'POST', body: {} });
      notify('Reports dismissed');
      reports.reload();
    } catch (error) {
      notifyError(error);
    } finally {
      setBusyId('');
    }
  }

  async function removeMoment(momentId) {
    setBusyId(momentId);
    try {
      await api('/admin/moments/' + momentId, { method: 'DELETE' });
      notify('Moment permanently deleted');
      reports.reload();
    } catch (error) {
      notifyError(error);
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="page page-narrow stack">
      <PageHeading title="Moderation" back="/" />
      {reports.pending && !reports.data ? (
        <PageSkeleton />
      ) : reports.error ? (
        <ErrorState error={reports.error} retry={reports.reload} />
      ) : !reports.data?.length ? (
        <EmptyState
          icon={ShieldAlert}
          title="No reported Moments"
          detail="Reported clips from the community appear here for review."
        />
      ) : (
        <div className="stack">
          {reports.data.map(({ moment, reportCount, reasons, lastReportedAt }) => {
            const busy = busyId === moment._id;
            return (
              <article key={moment._id} className="card panel stack">
                <div className="spread wrap">
                  <div className="inline">
                    <Avatar person={moment.userId} size={34} />
                    <div>
                      <strong>{moment.userId?.name || 'Player'}</strong>
                      <p className="caption">
                        @{moment.userId?.username || 'user'} · Last reported{' '}
                        {formatDate(lastReportedAt)}
                      </p>
                    </div>
                  </div>
                  <div className="inline wrap">
                    <Chip>
                      <Flag size={13} /> {reportCount} {reportCount === 1 ? 'report' : 'reports'}
                    </Chip>
                    {moment.isHidden && <Chip selected>Hidden</Chip>}
                  </div>
                </div>

                <div className="stack-sm">
                  <p>{moment.caption || 'No caption'}</p>
                  <div className="inline wrap">
                    {reasons.map((reason) => (
                      <span key={reason} className="jp-mini-chip">
                        {reason}
                      </span>
                    ))}
                  </div>
                  <Link className="jp-text-link" to={'/moment/' + moment._id}>
                    Open Moment →
                  </Link>
                </div>

                <div className="inline wrap">
                  <Button variant="secondary" disabled={busy} onClick={() => toggleHide(moment)}>
                    {moment.isHidden ? <Eye size={16} /> : <EyeOff size={16} />}
                    {moment.isHidden ? 'Unhide' : 'Hide'}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => dismissReports(moment._id)}
                  >
                    <Check size={16} /> Dismiss
                  </Button>
                  <Button variant="danger" disabled={busy} onClick={() => removeMoment(moment._id)}>
                    <Trash2 size={16} /> Delete
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
