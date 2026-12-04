import { useEffect, useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { momentCategories } from '@just-play/cricket';
import { api, errorText } from '@/api/apiClient';
import { notify } from '@/stores/uiStore';
import { Button, Sheet, Skeleton } from '@/components/ui';
import './MomentUpload.css';

function formatDuration(seconds = 0) {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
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

export default function MomentUpload({ onClose, onCreated }) {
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
          api('/matches?mine=all&limit=25'),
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
