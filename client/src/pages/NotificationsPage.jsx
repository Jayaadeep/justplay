import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Check, ChevronRight } from 'lucide-react';
import { api } from '@/api/apiClient';
import { formatDate } from '@/components/matches/MatchCard';
import { Avatar, Button, EmptyState, ErrorState, PageHeading, PageSkeleton } from '@/components/ui';
import { useResource } from '@/hooks/useResource';
import { useAuth } from '@/stores/authStore';
import { notifyError, useUI } from '@/stores/uiStore';

function messageFor(item) {
  const actor = item.actorId?.name || 'Someone';
  if (item.type === 'follow') return actor + ' started following you';
  if (item.type === 'like') return actor + ' liked your Moment';
  if (item.type === 'comment') return actor + ' commented on your Moment';
  return actor + ' updated a match';
}

function linkFor(item) {
  if (item.momentId) return '/moment/' + item.momentId;
  if (item.matchId) return '/match/' + item.matchId;
  if (item.actorId?.username) return '/player/' + item.actorId.username;
  return '/profile';
}

export default function NotificationsPage() {
  const user = useAuth((state) => state.user);
  const setUnread = useUI((state) => state.setUnread);
  const resource = useResource(user ? '/notifications?limit=40' : null, null);
  const items = resource.data?.items || [];

  useEffect(() => {
    if (resource.data) setUnread(resource.data.unreadCount || 0);
  }, [resource.data, setUnread]);

  async function markAllRead() {
    try {
      const result = await api('/notifications/read', { method: 'POST', body: {} });
      setUnread(result.unreadCount);
      resource.setData((current) =>
        current
          ? {
              ...current,
              unreadCount: result.unreadCount,
              items: current.items.map((row) => ({ ...row, read: true })),
            }
          : current,
      );
    } catch (error) {
      notifyError(error);
    }
  }

  if (!user) {
    return (
      <div className="page page-narrow stack">
        <PageHeading title="Notifications" back="/" />
        <EmptyState
          icon={Bell}
          title="Stay in the loop"
          detail="Sign in to see follows, likes, and match updates."
          action="Sign in"
          to="/login?next=/notifications"
        />
      </div>
    );
  }

  return (
    <div className="page page-narrow stack">
      <PageHeading
        title="Notifications"
        back="/"
        aside={
          items.some((item) => !item.read) && (
            <Button variant="ghost" onClick={markAllRead}>
              <Check size={17} /> Mark all read
            </Button>
          )
        }
      />
      {resource.pending && !resource.data ? (
        <PageSkeleton />
      ) : resource.error ? (
        <ErrorState error={resource.error} retry={resource.reload} />
      ) : items.length ? (
        <div className="card panel">
          {items.map((item) => (
            <Link key={item._id} className="list-row" to={linkFor(item)}>
              <Avatar person={item.actorId} />
              <span className="list-row-text">
                <strong>{messageFor(item)}</strong>
                <small>
                  {formatDate(item.createdAt)}
                  {!item.read ? ' · New' : ''}
                </small>
              </span>
              {!item.read && (
                <span
                  aria-hidden="true"
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: 'var(--green)',
                    flexShrink: 0,
                  }}
                />
              )}
              <ChevronRight size={18} />
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={Bell}
          title="No notifications yet"
          detail="Follows, Moment comments, and match updates appear here."
          action="Browse live matches"
          to="/matches"
        />
      )}
    </div>
  );
}
