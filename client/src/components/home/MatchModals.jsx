import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, Copy, Link2, QrCode, Send, ShieldCheck, Users } from 'lucide-react';
import { api, matchPath } from '../../api';
import { QrSvg } from '../../qr.jsx';
import { copyLink, whatsappUrl } from '../../share';
import { notify, notifyError, useAuth } from '../../store';
import { formatDate, TeamMark } from '../MatchCard';
import { Button, Sheet } from '../ui';
import './MatchModals.css';

export function ShareSheet({ title, url, code, onClose, children }) {
  const [showQr, setShowQr] = useState(false);
  return (
    <Sheet title="Share" onClose={onClose}>
      <div className="stack">
        {code && (
          <div className="jp-share-code-box">
            <span>Match code</span>
            <strong className="mono">{code}</strong>
            <button
              type="button"
              className="jp-btn jp-btn-outline"
              onClick={async () => {
                await copyLink(code);
                notify('Code copied');
              }}
            >
              <Copy size={15} strokeWidth={2} /> Copy code
            </button>
          </div>
        )}

        <div className="jp-share-actions">
          <button
            type="button"
            className="jp-btn jp-btn-white"
            onClick={async () => {
              await copyLink(url);
              notify('Link copied');
            }}
          >
            <Link2 size={16} strokeWidth={2} /> Copy link
          </button>
          <a
            href={whatsappUrl(title + '\n' + url)}
            target="_blank"
            rel="noreferrer"
            className="jp-btn jp-btn-outline"
          >
            <Send size={16} strokeWidth={2} /> WhatsApp
          </a>
          <button
            type="button"
            className="jp-btn jp-btn-outline"
            onClick={() => setShowQr((v) => !v)}
          >
            <QrCode size={16} strokeWidth={2} /> {showQr ? 'Hide QR' : 'QR code'}
          </button>
        </div>

        {showQr && (
          <div className="jp-qr-wrap">
            <QrSvg value={url} size={172} />
            <small className="caption">Scan to join or watch live</small>
          </div>
        )}
        {children}
      </div>
    </Sheet>
  );
}

export function JoinPreviewSheet({ code, onClose }) {
  const user = useAuth((state) => state.user);
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [teamChoice, setTeamChoice] = useState('');
  const [claimId, setClaimId] = useState('');
  const [mode, setMode] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingMsg, setPendingMsg] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const urlToken = new URLSearchParams(window.location.search).get('token');
    const q = urlToken ? '?token=' + encodeURIComponent(urlToken) : '';
    api('/join/' + encodeURIComponent(code) + q)
      .then((data) => {
        if (!cancelled) {
          setPreview(data);
          setTeamChoice(data.match.teamA?._id || '');
          if (data.guestMatches?.length) setClaimId(data.guestMatches[0].playerId);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.response?.data?.error?.message || err.message || 'Could not find match.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  async function watchLive() {
    setBusy(true);
    const urlToken = new URLSearchParams(window.location.search).get('token');
    try {
      await api('/join/' + encodeURIComponent(code), {
        method: 'POST',
        body: { role: 'viewer', ...(urlToken ? { token: urlToken } : {}) },
      });
      navigate(matchPath(preview.match));
      onClose();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitRole(role) {
    if (!user) {
      onClose();
      return navigate('/login?next=' + encodeURIComponent('/join/' + code));
    }
    setBusy(true);
    try {
      if (completed && claimId) {
        await api('/claims', { method: 'POST', body: { matchId: m._id, playerId: claimId } });
      } else {
        const urlToken = new URLSearchParams(window.location.search).get('token');
        const body =
          role === 'coscorer'
            ? { role: 'coscorer', ...(urlToken ? { token: urlToken } : {}) }
            : {
                role: 'player',
                teamId: teamChoice,
                ...(claimId ? { claimGuestId: claimId } : {}),
                ...(urlToken ? { token: urlToken } : {}),
              };
        await api('/join/' + encodeURIComponent(code), { method: 'POST', body });
      }
      setPendingMsg('Pending approval from ' + preview.match.scorerName);
      notify('Request sent to scorer');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  const m = preview?.match;
  const completed = m?.status === 'completed';
  const abandoned = m?.status === 'abandoned';

  return (
    <Sheet title="Join match" onClose={onClose}>
      {loading ? (
        <p className="caption">Looking up match {code}…</p>
      ) : error ? (
        <div className="stack">
          <p className="form-error" role="alert">
            {error}
          </p>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      ) : (
        <div className="stack">
          <div className="card panel stack-sm" style={{ background: 'var(--bg-sunken)' }}>
            <div className="spread">
              <span className="jp-scope-tag">CODE · {m.code}</span>
              <span className="caption">{m.oversPerInnings} overs</span>
            </div>
            <div className="inline" style={{ justifyContent: 'space-between', marginTop: 4 }}>
              <span className="inline">
                <TeamMark team={m.teamA} size={32} />
                <strong>{m.teamA?.name}</strong>
              </span>
              <span className="caption">vs</span>
              <span className="inline">
                <TeamMark team={m.teamB} alternate size={32} />
                <strong>{m.teamB?.name}</strong>
              </span>
            </div>
            <p className="caption">
              {m.venue} · {formatDate(m.scheduledAt)} · Scorer: {m.scorerName}
            </p>
          </div>

          {abandoned && <p className="caption">This match was abandoned — viewing only.</p>}
          {completed && <p className="caption">This match has finished.</p>}

          {preview.alreadyJoined ? (
            <div className="stack-sm">
              <p className="inline text-green">
                <Check size={16} strokeWidth={2} /> You&apos;re already in this match
              </p>
              <Link to={matchPath(m)} onClick={onClose} className="jp-btn jp-btn-white">
                Open match
              </Link>
            </div>
          ) : pendingMsg || preview.pendingRequest ? (
            <div className="card panel stack-sm">
              <p className="inline text-green">
                <ShieldCheck size={17} strokeWidth={2} />
                <strong>Pending approval</strong>
              </p>
              <p className="caption">
                Waiting for {m.scorerName} to approve your request. You&apos;ll get a notification
                once approved.
              </p>
              <Button variant="secondary" onClick={watchLive} busy={busy}>
                Watch live meanwhile
              </Button>
            </div>
          ) : (
            <div className="stack-sm">
              <Button onClick={watchLive} busy={busy}>
                {completed || abandoned ? 'View scorecard' : 'Watch live'}
              </Button>

              {!abandoned && mode !== 'play' && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (!user) {
                      onClose();
                      return navigate('/login?next=' + encodeURIComponent('/join/' + code));
                    }
                    setMode('play');
                  }}
                >
                  <Users size={16} strokeWidth={2} />{' '}
                  {completed ? 'Claim my stats' : "I'm playing in this match"}
                </Button>
              )}

              {mode === 'play' && (
                <div className="card panel stack-sm" style={{ background: 'var(--bg-sunken)' }}>
                  <p className="caption">Pick your team</p>
                  <div className="inline">
                    {[m.teamA, m.teamB].map((t) => (
                      <button
                        key={t._id}
                        type="button"
                        className={'jp-filter-chip ' + (teamChoice === t._id ? 'active' : '')}
                        onClick={() => setTeamChoice(t._id)}
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>
                  {preview.guestMatches?.length > 0 && (
                    <div className="stack-sm">
                      <p className="caption">Is this you on the scorecard? Claim your stats:</p>
                      {preview.guestMatches.map((g) => (
                        <label key={g.playerId} className="inline" style={{ cursor: 'pointer' }}>
                          <input
                            type="radio"
                            name="claimGuest"
                            checked={claimId === g.playerId}
                            onChange={() => {
                              setClaimId(g.playerId);
                              setTeamChoice(g.teamId);
                            }}
                          />
                          <span>
                            {g.name} ({g.teamShortName})
                          </span>
                        </label>
                      ))}
                      <label className="inline" style={{ cursor: 'pointer' }}>
                        <input
                          type="radio"
                          name="claimGuest"
                          checked={!claimId}
                          onChange={() => setClaimId('')}
                        />
                        <span className="caption">Add me as a new player instead</span>
                      </label>
                    </div>
                  )}
                  <Button onClick={() => submitRole('player')} busy={busy}>
                    Send request to scorer
                  </Button>
                </div>
              )}

              {preview.isScorerCode && !abandoned && (
                <Button variant="ghost" onClick={() => submitRole('coscorer')} busy={busy}>
                  <ShieldCheck size={16} strokeWidth={2} /> I&apos;m the co-scorer
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
