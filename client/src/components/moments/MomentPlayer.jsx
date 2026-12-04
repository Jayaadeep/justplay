import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ExternalLink,
  Flag,
  Heart,
  MoreHorizontal,
  Play,
  Share2,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { matchPath } from '@/api/apiClient';
import { Avatar } from '@/components/ui';
import './MomentPlayer.css';

export default function MomentPlayer({
  moment,
  active,
  shouldPreload,
  muted,
  onToggleMute,
  onToggleLike,
  onShare,
  onReport,
  onDelete,
  onViewed,
}) {
  const videoRef = useRef(null);
  const viewSent = useRef(false);
  const [paused, setPaused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (active) {
      vid.muted = muted;
      const playPromise = vid.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {});
      }
      setPaused(false);
      if (!viewSent.current) {
        viewSent.current = true;
        onViewed(moment._id);
      }
    } else {
      vid.pause();
      setMenuOpen(false);
    }
  }, [active, muted, moment._id, onViewed]);

  function togglePlay() {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().catch(() => {});
      setPaused(false);
    } else {
      vid.pause();
      setPaused(true);
    }
  }

  const matchObj = moment.matchId && typeof moment.matchId === 'object' ? moment.matchId : null;
  const scorecardUrl = matchObj
    ? `/match/${matchObj._id}?tab=commentary${
        moment.overNumber !== undefined && moment.ballInOver !== undefined
          ? `&over=${moment.overNumber}&ball=${moment.ballInOver}`
          : ''
      }`
    : null;
  const matchLabel = matchObj
    ? matchObj.title ||
      `${matchObj.teamA?.shortName || 'T1'} vs ${matchObj.teamB?.shortName || 'T2'}`
    : '';
  const uploader = moment.userId;

  const infoContent = (
    <div className="jp-moment-meta">
      <div className="jp-moment-badges">
        <span className="jp-moment-cat">{(moment.category || 'other').toUpperCase()}</span>
        {moment.overNumber !== undefined && moment.ballInOver !== undefined && (
          <span className="jp-moment-over mono">
            Ov {moment.overNumber}.{moment.ballInOver}
          </span>
        )}
      </div>

      {moment.players?.length > 0 && (
        <div className="jp-moment-players">
          {moment.players.map((p) => (
            <span key={p} className="jp-moment-player-chip">
              {p}
            </span>
          ))}
        </div>
      )}

      {moment.caption && <p className="jp-moment-caption">{moment.caption}</p>}

      {matchObj && (
        <Link to={matchPath(matchObj)} className="jp-moment-match-link">
          <strong>{matchLabel}</strong>
          {matchObj.venue ? <small>{matchObj.venue}</small> : null}
        </Link>
      )}

      {uploader && (
        <Link to={`/player/${uploader.username}`} className="jp-moment-uploader">
          <Avatar person={uploader} size={28} ring />
          <span>
            <strong>{uploader.name}</strong>
            <small>@{uploader.username}</small>
          </span>
        </Link>
      )}

      <div className="jp-moment-side-actions">
        <button
          type="button"
          className={'jp-btn jp-btn-outline ' + (moment.liked ? 'is-liked' : '')}
          onClick={() => onToggleLike(moment)}
        >
          <Heart size={16} strokeWidth={2} fill={moment.liked ? 'currentColor' : 'none'} />
          <span className="mono">{moment.likesCount || 0}</span>
        </button>

        <button type="button" className="jp-btn jp-btn-outline" onClick={() => onShare(moment)}>
          <Share2 size={16} strokeWidth={2} /> Share
        </button>

        {scorecardUrl && (
          <Link to={scorecardUrl} className="jp-btn jp-btn-green">
            <ExternalLink size={15} strokeWidth={2} /> View in scorecard
          </Link>
        )}

        <div className="jp-popover-wrap">
          <button
            type="button"
            className="jp-icon-square"
            aria-label="More moment actions"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <MoreHorizontal size={16} strokeWidth={2} />
          </button>
          {menuOpen && (
            <div className="jp-popover jp-account-popover">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onReport(moment);
                }}
              >
                <Flag size={15} strokeWidth={2} /> Report clip
              </button>
              {moment.canDelete && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(moment);
                  }}
                >
                  <Trash2 size={15} strokeWidth={2} /> Delete clip
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <article className="jp-reel-slide" data-moment-id={moment._id}>
      <div className="jp-reel-stage">
        <div className="jp-reel-video-box">
          <video
            ref={videoRef}
            src={moment.videoUrl}
            poster={moment.thumbnailUrl || undefined}
            loop
            playsInline
            muted={muted}
            preload={shouldPreload ? 'auto' : 'none'}
            onClick={togglePlay}
            className="jp-reel-video"
          />

          <button
            type="button"
            className="jp-mute-btn"
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            onClick={onToggleMute}
          >
            {muted ? <VolumeX size={18} strokeWidth={2} /> : <Volume2 size={18} strokeWidth={2} />}
          </button>

          {paused && (
            <button
              type="button"
              className="jp-center-play"
              aria-label="Play video"
              onClick={togglePlay}
            >
              <Play size={28} strokeWidth={2} fill="currentColor" />
            </button>
          )}

          {/* Mobile overlay */}
          <div className="jp-reel-mobile-overlay">
            <div className="jp-reel-mobile-copy">
              <div className="jp-moment-badges">
                <span className="jp-moment-cat">{(moment.category || 'other').toUpperCase()}</span>
                {moment.overNumber !== undefined && moment.ballInOver !== undefined && (
                  <span className="jp-moment-over mono">
                    Ov {moment.overNumber}.{moment.ballInOver}
                  </span>
                )}
              </div>
              {moment.players?.length > 0 && (
                <p className="jp-reel-mobile-players">{moment.players.join(', ')}</p>
              )}
              {moment.caption && <p className="jp-reel-mobile-caption">{moment.caption}</p>}
              {matchObj && (
                <Link to={matchPath(matchObj)} className="jp-reel-mobile-match">
                  {matchLabel}
                </Link>
              )}
              {uploader && (
                <Link to={`/player/${uploader.username}`} className="jp-reel-mobile-user">
                  @{uploader.username}
                </Link>
              )}
            </div>

            <div className="jp-reel-mobile-rail">
              <button
                type="button"
                className={'jp-rail-btn ' + (moment.liked ? 'is-liked' : '')}
                aria-label="Like moment"
                onClick={() => onToggleLike(moment)}
              >
                <Heart size={22} strokeWidth={2} fill={moment.liked ? 'currentColor' : 'none'} />
                <span className="mono">{moment.likesCount || 0}</span>
              </button>
              <button
                type="button"
                className="jp-rail-btn"
                aria-label="Share moment"
                onClick={() => onShare(moment)}
              >
                <Share2 size={21} strokeWidth={2} />
                <span>Share</span>
              </button>
              {scorecardUrl && (
                <Link to={scorecardUrl} className="jp-rail-btn" aria-label="View in scorecard">
                  <ExternalLink size={20} strokeWidth={2} />
                  <span>Scorecard</span>
                </Link>
              )}
              <button
                type="button"
                className="jp-rail-btn"
                aria-label="More options"
                onClick={() => setMenuOpen((v) => !v)}
              >
                <MoreHorizontal size={21} strokeWidth={2} />
              </button>
            </div>
          </div>

          {menuOpen && (
            <div className="jp-mobile-action-drawer">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onReport(moment);
                }}
              >
                <Flag size={16} strokeWidth={2} /> Report clip
              </button>
              {moment.canDelete && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(moment);
                  }}
                >
                  <Trash2 size={16} strokeWidth={2} /> Delete clip
                </button>
              )}
              <button type="button" onClick={() => setMenuOpen(false)}>
                <X size={16} strokeWidth={2} /> Cancel
              </button>
            </div>
          )}
        </div>

        {/* Desktop side detail panel */}
        <aside className="jp-reel-side-panel">{infoContent}</aside>
      </div>
    </article>
  );
}
