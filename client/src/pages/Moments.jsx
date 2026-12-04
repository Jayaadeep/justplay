import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clapperboard,
  ExternalLink,
  Flag,
  Heart,
  MoreHorizontal,
  Play,
  Plus,
  Share2,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { momentCategories } from '@just-play/cricket';
import { api, errorText, matchPath } from '../api';
import { ShareSheet } from '../components/home/MatchModals';
import { Avatar, Button, Sheet, Skeleton } from '../components/ui';
import { notify, notifyError, useAuth } from '../store';
import './moments.css';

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

function formatDuration(seconds = 0) {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function MomentSlide({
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

function uploadFileWithProgress(path, fieldName, file, onProgress) {
  return new Promise((resolve, reject) => {
    const origin = import.meta.env.VITE_API_ORIGIN || '';
    const xhr = new XMLHttpRequest();
    xhr.open('POST', origin + '/api/v1' + path);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) resolve(json.data);
        else reject(new Error(json.error?.message || 'Upload failed'));
      } catch {
        reject(new Error('Upload failed'));
      }
    };
    xhr.onerror = () => reject(new Error('Network error while uploading'));
    const form = new FormData();
    form.append(fieldName, file);
    xhr.send(form);
  });
}

function captureThumbnail(videoEl, timeSec) {
  return new Promise((resolve) => {
    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) return resolve(null);
    const canvas = document.createElement('canvas');
    const ratio = videoEl.videoWidth / videoEl.videoHeight;
    canvas.width = 360;
    canvas.height = Math.round(360 / ratio) || 640;
    const prevTime = videoEl.currentTime;
    const draw = () => {
      try {
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.8);
      } catch {
        resolve(null);
      }
    };
    if (Math.abs(prevTime - timeSec) < 0.15) {
      draw();
    } else {
      const onSeeked = () => {
        videoEl.removeEventListener('seeked', onSeeked);
        draw();
      };
      videoEl.addEventListener('seeked', onSeeked);
      videoEl.currentTime = timeSec;
    }
  });
}

function PostMomentSheet({ onClose, onCreated }) {
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [rawDuration, setRawDuration] = useState(0);
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(0);

  const [matches, setMatches] = useState([]);
  const [matchesLoading, setMatchesLoading] = useState(true);
  const [matchId, setMatchId] = useState('');
  const [matchDetail, setMatchDetail] = useState(null);

  const [deliveryKey, setDeliveryKey] = useState('');
  const [category, setCategory] = useState('six');
  const [selectedPlayers, setSelectedPlayers] = useState([]);
  const [customPlayer, setCustomPlayer] = useState('');
  const [caption, setCaption] = useState('');

  const [progress, setProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const previewRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    async function loadRecentMatches() {
      setMatchesLoading(true);
      try {
        const [mineList, liveList] = await Promise.all([
          api('/matches?mine=true&limit=25'),
          api('/matches?status=live&limit=10'),
        ]);
        const cutoff = Date.now() - 30 * 86400000;
        const map = new Map();
        for (const m of [...(mineList || []), ...(liveList || [])]) {
          const ts = new Date(m.updatedAt || m.scheduledAt || m.createdAt || Date.now()).getTime();
          if (ts >= cutoff && !map.has(m._id)) map.set(m._id, m);
        }
        if (!cancelled) {
          const arr = Array.from(map.values());
          setMatches(arr);
          if (arr[0]) setMatchId(arr[0]._id);
        }
      } catch (err) {
        if (!cancelled) setError(errorText(err));
      } finally {
        if (!cancelled) setMatchesLoading(false);
      }
    }
    loadRecentMatches();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!matchId) {
      setMatchDetail(null);
      return;
    }
    let cancelled = false;
    api('/matches/' + matchId)
      .then((res) => {
        if (!cancelled) {
          setMatchDetail(res);
          setDeliveryKey('');
          setSelectedPlayers([]);
        }
      })
      .catch(() => {
        if (!cancelled) setMatchDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [matchId]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function onPickVideo(event) {
    const picked = event.target.files?.[0];
    if (!picked) return;
    setError('');
    if (!['video/mp4', 'video/quicktime', 'video/webm'].includes(picked.type)) {
      return setError('Choose an MP4, MOV, or WebM video file.');
    }
    if (picked.size > 50 * 1024 * 1024) {
      return setError('Video size must be 50 MB or smaller.');
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(picked);
    setFile(picked);
    setPreviewUrl(url);
  }

  function onMetadataLoaded() {
    const vid = previewRef.current;
    if (!vid) return;
    const dur = Math.max(1, Math.round(vid.duration || 0));
    setRawDuration(dur);
    setStartTime(0);
    setEndTime(Math.min(60, dur));
  }

  const deliveries = useMemo(() => {
    const list = [];
    for (const inn of matchDetail?.state?.innings || []) {
      for (const ball of inn.deliveries || []) {
        const label = `${ball.overNumber}.${ball.ballInOver} — ${ball.commentary || `${ball.runs} runs`}`;
        list.push({
          key: `${inn.number}:${ball.overNumber}:${ball.ballInOver}`,
          overNumber: ball.overNumber,
          ballInOver: ball.ballInOver,
          label,
        });
      }
    }
    return list.reverse();
  }, [matchDetail]);

  const lineupPlayers = useMemo(() => {
    if (!matchDetail) return [];
    const seen = new Set();
    const out = [];
    for (const p of [...(matchDetail.lineup?.teamA || []), ...(matchDetail.lineup?.teamB || [])]) {
      if (p.name && !seen.has(p.name)) {
        seen.add(p.name);
        out.push(p.name);
      }
    }
    return out;
  }, [matchDetail]);

  function togglePlayer(name) {
    setSelectedPlayers((prev) =>
      prev.includes(name)
        ? prev.filter((x) => x !== name)
        : prev.length < 4
          ? [...prev, name]
          : prev,
    );
  }

  function addCustomPlayer() {
    const clean = customPlayer.trim();
    if (!clean || selectedPlayers.includes(clean) || selectedPlayers.length >= 4) return;
    setSelectedPlayers((prev) => [...prev, clean]);
    setCustomPlayer('');
  }

  const clipDuration = Math.max(0, endTime - startTime);
  const validTrim = clipDuration > 0 && clipDuration <= 60;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!file) return setError('Choose a video first.');
    if (!validTrim) return setError('Trimmed clip must be between 1 and 60 seconds.');
    if (!matchId) return setError('Tag the match this highlight comes from.');
    setError('');
    setSubmitting(true);
    setProgress(5);

    try {
      const thumbBlob = await captureThumbnail(previewRef.current, startTime);
      let thumbnailUrl;
      if (thumbBlob) {
        const thumbRes = await uploadFileWithProgress(
          '/media/image',
          'image',
          new File([thumbBlob], 'thumb.jpg', { type: 'image/jpeg' }),
        );
        thumbnailUrl = thumbRes.url;
      }

      const vidRes = await uploadFileWithProgress('/media/video', 'video', file, (pct) =>
        setProgress(Math.max(10, Math.min(92, pct))),
      );

      setProgress(96);
      const chosenBall = deliveries.find((d) => d.key === deliveryKey);
      const created = await api('/moments', {
        method: 'POST',
        body: {
          videoUrl: vidRes.url,
          ...(vidRes.publicId ? { cloudinaryPublicId: vidRes.publicId } : {}),
          ...(thumbnailUrl ? { thumbnailUrl } : {}),
          matchId,
          category,
          caption: caption.trim() || undefined,
          duration: clipDuration,
          ...(chosenBall
            ? { overNumber: chosenBall.overNumber, ballInOver: chosenBall.ballInOver }
            : {}),
          ...(selectedPlayers.length ? { players: selectedPlayers } : {}),
        },
      });
      setProgress(100);
      notify('Moment posted');
      onCreated(created);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Sheet title="Post a Moment" onClose={onClose}>
      <form className="stack" onSubmit={handleSubmit}>
        <label className="jp-upload-drop">
          <Upload size={20} strokeWidth={2} className="text-green" />
          <span>{file ? file.name : 'Choose video (MP4, MOV, WebM · max 50 MB)'}</span>
          <input
            type="file"
            accept="video/mp4,video/quicktime,video/webm"
            className="sr-only"
            onChange={onPickVideo}
          />
        </label>

        {previewUrl && (
          <div className="jp-trim-box stack-sm">
            <video
              ref={previewRef}
              src={previewUrl}
              controls
              muted
              onLoadedMetadata={onMetadataLoaded}
              className="jp-trim-preview"
            />
            {rawDuration > 0 && (
              <div className="jp-trim-controls">
                <div className="spread">
                  <small>
                    Trim: <span className="mono">{formatDuration(startTime)}</span> to{' '}
                    <span className="mono">{formatDuration(endTime)}</span>
                  </small>
                  <small className="mono" style={{ color: validTrim ? 'var(--green)' : '#ff6b6b' }}>
                    {clipDuration}s / 60s max
                  </small>
                </div>
                <div className="jp-trim-sliders">
                  <label>
                    <span>Start</span>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, endTime - 1)}
                      value={startTime}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setStartTime(v);
                        if (previewRef.current) previewRef.current.currentTime = v;
                      }}
                    />
                  </label>
                  <label>
                    <span>End</span>
                    <input
                      type="range"
                      min={Math.min(rawDuration, startTime + 1)}
                      max={rawDuration}
                      value={endTime}
                      onChange={(e) => setEndTime(Number(e.target.value))}
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="stack-sm">
          <label className="jp-field-label" htmlFor="moment-match-select">
            Tag match (last 30 days)
          </label>
          {matchesLoading ? (
            <Skeleton style={{ height: 44 }} />
          ) : !matches.length ? (
            <p className="caption">Score or follow a match in the last 30 days to post a Moment.</p>
          ) : (
            <select
              id="moment-match-select"
              className="jp-input"
              required
              value={matchId}
              onChange={(e) => setMatchId(e.target.value)}
            >
              {matches.map((m) => (
                <option key={m._id} value={m._id}>
                  {m.title || `${m.teamA?.shortName || 'T1'} vs ${m.teamB?.shortName || 'T2'}`}
                </option>
              ))}
            </select>
          )}
        </div>

        {deliveries.length > 0 && (
          <div className="stack-sm">
            <label className="jp-field-label" htmlFor="moment-ball-select">
              Tag delivery (optional)
            </label>
            <select
              id="moment-ball-select"
              className="jp-input"
              value={deliveryKey}
              onChange={(e) => setDeliveryKey(e.target.value)}
            >
              <option value="">No specific ball tagged</option>
              {deliveries.slice(0, 60).map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="stack-sm">
          <span className="jp-field-label">Category</span>
          <div className="jp-filter-chips">
            {momentCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={'jp-filter-chip ' + (category === cat ? 'active' : '')}
                onClick={() => setCategory(cat)}
              >
                {cat.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="stack-sm">
          <span className="jp-field-label">Players involved (up to 4)</span>
          {lineupPlayers.length > 0 && (
            <div className="jp-filter-chips">
              {lineupPlayers.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={'jp-filter-chip ' + (selectedPlayers.includes(name) ? 'active' : '')}
                  onClick={() => togglePlayer(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          <div className="inline">
            <input
              type="text"
              className="jp-input"
              placeholder="Add player name"
              value={customPlayer}
              onChange={(e) => setCustomPlayer(e.target.value)}
              maxLength={60}
            />
            <button type="button" className="jp-btn jp-btn-outline" onClick={addCustomPlayer}>
              Add
            </button>
          </div>
        </div>

        <div className="stack-sm">
          <div className="spread">
            <label className="jp-field-label" htmlFor="moment-caption">
              Caption
            </label>
            <small className="caption mono">{caption.length}/150</small>
          </div>
          <textarea
            id="moment-caption"
            className="jp-input jp-textarea"
            maxLength={150}
            rows={2}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Describe this highlight..."
          />
        </div>

        {submitting && (
          <div className="jp-upload-progress">
            <div style={{ width: `${progress}%` }} />
          </div>
        )}

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <Button
          type="submit"
          busy={submitting}
          disabled={!file || !validTrim || !matchId || submitting}
          className="button-block"
        >
          {submitting ? `Uploading ${progress}%` : 'Post Moment'}
        </Button>
      </form>
    </Sheet>
  );
}

export default function Moments({ mode = 'feed' }) {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const user = useAuth((state) => state.user);

  const tab = feedTabs.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'for-you';
  const matchFilter = params.get('match') || params.get('matchId') || '';
  const playerFilter = params.get('player') || params.get('userId') || '';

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

  const feedRef = useRef(null);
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
        if (matchFilter) query.set('match', matchFilter);
        if (playerFilter) query.set('player', playerFilter);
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
  }, [items]);

  useEffect(() => {
    if (hasMore && nextCursor && activeIndex >= items.length - 3 && !loading) {
      loadFeed(nextCursor, true);
    }
  }, [activeIndex, items.length, hasMore, nextCursor, loading, loadFeed]);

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
        setMuted((prev) => {
          const next = !prev;
          sessionStorage.setItem('jp-moments-muted', String(next));
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, scrollToIndex]);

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

  const emptyFollowingPrompt = tab === 'following' && !user;
  const emptyNearPrompt = tab === 'near' && user && !user.city;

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

      {loading ? (
        <div className="jp-moments-state">
          <Skeleton className="jp-moment-skeleton" />
        </div>
      ) : error ? (
        <div className="jp-moments-state">
          <div className="card jp-section-error">
            <p>{errorText(error)}</p>
            <button
              type="button"
              className="jp-btn jp-btn-outline"
              onClick={() => loadFeed(0, false)}
            >
              Retry
            </button>
          </div>
        </div>
      ) : !items.length ? (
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
                <button type="button" className="jp-btn jp-btn-green" onClick={openPostModal}>
                  Post a Moment
                </button>
              )}
              {tab !== 'for-you' && (
                <button
                  type="button"
                  className="jp-btn jp-btn-outline"
                  onClick={() => setTab('for-you')}
                >
                  Switch to For you
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="jp-moments-viewport">
          <div ref={feedRef} className="jp-reel-feed">
            {items.map((moment, idx) => (
              <MomentSlide
                key={moment._id}
                moment={moment}
                active={idx === activeIndex}
                shouldPreload={Math.abs(idx - activeIndex) <= 2}
                muted={muted}
                onToggleMute={toggleMute}
                onToggleLike={toggleLike}
                onShare={(m) => setShareMoment(m)}
                onReport={(m) => setReportTarget(m)}
                onDelete={handleDelete}
                onViewed={markViewed}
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
      )}

      {postOpen && (
        <PostMomentSheet
          onClose={() => {
            setPostOpen(false);
            if (mode === 'upload') navigate('/moments', { replace: true });
          }}
          onCreated={() => {
            setPostOpen(false);
            if (mode === 'upload') navigate('/moments', { replace: true });
            loadFeed(0, false);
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
