import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, Plus, X } from 'lucide-react';
import { api } from '@/api/apiClient';
import { ShareSheet } from '@/components/common/ShareSheet';
import MomentsFeed from '@/components/moments/MomentsFeed';
import MomentUpload from '@/components/moments/MomentUpload';
import { Sheet } from '@/components/ui';
import { useAuth } from '@/stores/authStore';
import { notify, notifyError } from '@/stores/uiStore';
import './MomentsPage.css';

const feedTabs = [
  ['for-you', 'For you'],
  ['following', 'Following'],
  ['near', 'Near me'],
];

const reportReasons = [
  ['spam', 'Spam or repetitive'],
  ['inappropriate', 'Inappropriate content'],
  ['harassment', 'Harassment or abuse'],
  ['misleading', 'Wrong match or misleading'],
];

export default function MomentsPage({ mode = 'feed' }) {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const user = useAuth((state) => state.user);

  const tab = feedTabs.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'for-you';
  const matchFilter = params.get('matchId') || '';
  const playerFilter = params.get('userId') || '';

  const [items, setItems] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(() => sessionStorage.getItem('jp-moments-muted') !== 'false');

  const [postOpen, setPostOpen] = useState(mode === 'upload');
  const [shareMoment, setShareMoment] = useState(null);
  const [reportTarget, setReportTarget] = useState(null);
  const seenIds = useRef(new Set());

  const loadFeed = useCallback(
    async (cursorParam = null, append = false) => {
      if (!append) setLoading(true);
      setError(null);
      try {
        if (mode === 'single' && id) {
          const single = await api('/moments/' + id);
          setItems(single ? [single] : []);
          setHasMore(false);
          setNextCursor(null);
          setActiveIndex(0);
          return;
        }
        const query = new URLSearchParams({
          tab,
          limit: '10',
        });
        if (cursorParam) query.set('cursor', cursorParam);
        if (matchFilter) query.set('matchId', matchFilter);
        if (playerFilter) query.set('userId', playerFilter);
        const res = await api('/moments?' + query);
        setItems((prev) => (append ? [...prev, ...(res.items || [])] : res.items || []));
        setHasMore(Boolean(res.hasMore));
        setNextCursor(res.nextCursor || null);
        if (!append) setActiveIndex(0);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
      }
    },
    [mode, id, tab, matchFilter, playerFilter],
  );

  useEffect(() => {
    loadFeed(null, false);
  }, [loadFeed]);

  useEffect(() => {
    setPostOpen(mode === 'upload');
  }, [mode]);

  function toggleMute() {
    setMuted((prev) => {
      const next = !prev;
      sessionStorage.setItem('jp-moments-muted', String(next));
      return next;
    });
  }

  async function toggleLike(moment) {
    if (!user) return navigate('/login?next=/moments');
    const nextLiked = !moment.liked;
    setItems((prev) =>
      prev.map((m) =>
        m._id === moment._id
          ? {
              ...m,
              liked: nextLiked,
              likesCount: Math.max(0, (m.likesCount || 0) + (nextLiked ? 1 : -1)),
            }
          : m,
      ),
    );
    try {
      await api(`/moments/${moment._id}/like`, { method: nextLiked ? 'POST' : 'DELETE' });
    } catch (err) {
      setItems((prev) => prev.map((m) => (m._id === moment._id ? moment : m)));
      notifyError(err);
    }
  }

  const markViewed = useCallback((momentId) => {
    if (seenIds.current.has(momentId)) return;
    seenIds.current.add(momentId);
    api(`/moments/${momentId}/view`, { method: 'POST' }).catch(() => {});
  }, []);

  async function submitReport(reason) {
    if (!reportTarget) return;
    if (!user) return navigate('/login?next=/moments');
    try {
      await api(`/moments/${reportTarget._id}/report`, {
        method: 'POST',
        body: { reason },
      });
      setItems((prev) => prev.filter((m) => m._id !== reportTarget._id));
      setReportTarget(null);
      notify('Moment reported and hidden from your feed');
    } catch (err) {
      notifyError(err);
    }
  }

  async function handleDelete(moment) {
    try {
      await api(`/moments/${moment._id}`, { method: 'DELETE' });
      setItems((prev) => prev.filter((m) => m._id !== moment._id));
      notify('Moment deleted');
    } catch (err) {
      notifyError(err);
    }
  }

  function setTab(nextTab) {
    const next = new URLSearchParams(params);
    next.set('tab', nextTab);
    setParams(next, { replace: true });
  }

  function openPostModal() {
    if (!user) return navigate('/login?next=/moments/upload');
    setPostOpen(true);
  }

  return (
    <div className="jp-moments-page">
      <header className="jp-moments-bar">
        <div className="jp-moments-bar-left">
          <Link to="/" className="jp-mobile-back" aria-label="Back to home">
            <ChevronLeft size={20} strokeWidth={2} />
          </Link>
          <div className="jp-seg-tabs" role="tablist" aria-label="Moments feed">
            {feedTabs.map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={tab === key ? 'active' : ''}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {(matchFilter || playerFilter) && (
            <button
              type="button"
              className="jp-filter-chip active"
              onClick={() => navigate('/moments')}
            >
              Filtered · Clear <X size={13} strokeWidth={2} />
            </button>
          )}
        </div>

        <div className="jp-moments-bar-right">
          <button
            type="button"
            className="jp-btn jp-btn-green jp-post-desktop"
            onClick={openPostModal}
          >
            <Plus size={16} strokeWidth={2.2} /> Post a Moment
          </button>
          <button
            type="button"
            className="jp-post-mobile"
            aria-label="Post a Moment"
            onClick={openPostModal}
          >
            <Plus size={20} strokeWidth={2.2} />
          </button>
        </div>
      </header>

      <MomentsFeed
        items={items}
        loading={loading}
        error={error}
        hasMore={hasMore}
        nextCursor={nextCursor}
        activeIndex={activeIndex}
        setActiveIndex={setActiveIndex}
        muted={muted}
        tab={tab}
        user={user}
        onRetry={() => loadFeed(null, false)}
        onLoadMore={(cursor) => loadFeed(cursor, true)}
        onToggleMute={toggleMute}
        onSetMuted={setMuted}
        onToggleLike={toggleLike}
        onShare={setShareMoment}
        onReport={setReportTarget}
        onDelete={handleDelete}
        onViewed={markViewed}
        onOpenPost={openPostModal}
        onSetTab={setTab}
      />

      {postOpen && (
        <MomentUpload
          onClose={() => {
            setPostOpen(false);
            if (mode === 'upload') navigate('/moments', { replace: true });
          }}
          onCreated={() => {
            setPostOpen(false);
            if (mode === 'upload') navigate('/moments', { replace: true });
            loadFeed(null, false);
          }}
        />
      )}

      {shareMoment && (
        <ShareSheet
          title={shareMoment.caption || 'Match Moment on Just Play'}
          url={new URL('/moment/' + shareMoment._id, window.location.origin).href}
          onClose={() => setShareMoment(null)}
        />
      )}

      {reportTarget && (
        <Sheet title="Report clip" onClose={() => setReportTarget(null)}>
          <div className="stack-sm">
            <p className="muted">
              Tell us what&apos;s wrong with this clip. It will be hidden from your feed.
            </p>
            {reportReasons.map(([reasonKey, reasonLabel]) => (
              <button
                key={reasonKey}
                type="button"
                className="list-row"
                onClick={() => submitReport(reasonKey)}
              >
                <span>{reasonLabel}</span>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}
