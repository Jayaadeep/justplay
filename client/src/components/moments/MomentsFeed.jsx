import { useCallback, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp, Clapperboard } from 'lucide-react';
import { errorText } from '@/api/apiClient';
import { Skeleton } from '@/components/ui';
import MomentPlayer from '@/components/moments/MomentPlayer';
import './MomentsFeed.css';

export default function MomentsFeed({
  items,
  loading,
  error,
  hasMore,
  nextCursor,
  activeIndex,
  setActiveIndex,
  muted,
  tab,
  user,
  onRetry,
  onLoadMore,
  onToggleMute,
  onSetMuted,
  onToggleLike,
  onShare,
  onReport,
  onDelete,
  onViewed,
  onOpenPost,
  onSetTab,
}) {
  const feedRef = useRef(null);

  useEffect(() => {
    const root = feedRef.current;
    if (!root || !items.length) return;
    const slides = root.querySelectorAll('.jp-reel-slide');
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idx = items.findIndex(
              (m) => m._id === entry.target.getAttribute('data-moment-id'),
            );
            if (idx >= 0) setActiveIndex(idx);
          }
        }
      },
      { root, threshold: 0.6 },
    );
    slides.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [items, setActiveIndex]);

  useEffect(() => {
    if (hasMore && nextCursor && activeIndex >= items.length - 3 && !loading) {
      onLoadMore(nextCursor);
    }
  }, [activeIndex, items.length, hasMore, nextCursor, loading, onLoadMore]);

  const scrollToIndex = useCallback(
    (index) => {
      const clamped = Math.max(0, Math.min(items.length - 1, index));
      const root = feedRef.current;
      const target = root?.querySelectorAll('.jp-reel-slide')?.[clamped];
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [items.length],
  );

  useEffect(() => {
    const onKey = (event) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        scrollToIndex(activeIndex - 1);
      } else if (event.key.toLowerCase() === 'm') {
        onSetMuted((prev) => {
          const next = !prev;
          sessionStorage.setItem('jp-moments-muted', String(next));
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, scrollToIndex, onSetMuted]);

  const emptyFollowingPrompt = tab === 'following' && !user;
  const emptyNearPrompt = tab === 'near' && user && !user.city;

  if (loading) {
    return (
      <div className="jp-moments-state">
        <Skeleton className="jp-moment-skeleton" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="jp-moments-state">
        <div className="card jp-section-error">
          <p>{errorText(error)}</p>
          <button type="button" className="jp-btn jp-btn-outline" onClick={onRetry}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!items.length) {
    return (
      <div className="jp-moments-state">
        <div className="card jp-moments-empty">
          <span className="jp-moments-empty-icon">
            <Clapperboard size={24} strokeWidth={2} />
          </span>
          <h2>
            {emptyFollowingPrompt
              ? 'Sign in to see Moments from your circle'
              : emptyNearPrompt
                ? 'Add your city to see local Moments'
                : 'No Moments here yet'}
          </h2>
          <p className="muted">
            {emptyFollowingPrompt
              ? 'Follow players and matches to fill this feed.'
              : emptyNearPrompt
                ? 'Update your profile city so we can surface highlights nearby.'
                : 'Be the first to share a match highlight clip.'}
          </p>
          <div className="inline wrap">
            {emptyFollowingPrompt ? (
              <Link to="/login?next=/moments" className="jp-btn jp-btn-green">
                Sign in
              </Link>
            ) : emptyNearPrompt ? (
              <Link to="/settings" className="jp-btn jp-btn-green">
                Update city
              </Link>
            ) : (
              <button type="button" className="jp-btn jp-btn-green" onClick={onOpenPost}>
                Post a Moment
              </button>
            )}
            {tab !== 'for-you' && (
              <button
                type="button"
                className="jp-btn jp-btn-outline"
                onClick={() => onSetTab('for-you')}
              >
                Switch to For you
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="jp-moments-viewport">
      <div ref={feedRef} className="jp-reel-feed">
        {items.map((moment, idx) => (
          <MomentPlayer
            key={moment._id}
            moment={moment}
            active={idx === activeIndex}
            shouldPreload={Math.abs(idx - activeIndex) <= 2}
            muted={muted}
            onToggleMute={onToggleMute}
            onToggleLike={onToggleLike}
            onShare={onShare}
            onReport={onReport}
            onDelete={onDelete}
            onViewed={onViewed}
          />
        ))}
      </div>

      <div className="jp-reel-nav-arrows">
        <button
          type="button"
          className="jp-icon-square"
          aria-label="Previous Moment"
          disabled={activeIndex <= 0}
          onClick={() => scrollToIndex(activeIndex - 1)}
        >
          <ChevronUp size={18} strokeWidth={2} />
        </button>
        <button
          type="button"
          className="jp-icon-square"
          aria-label="Next Moment"
          disabled={activeIndex >= items.length - 1}
          onClick={() => scrollToIndex(activeIndex + 1)}
        >
          <ChevronDown size={18} strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}
