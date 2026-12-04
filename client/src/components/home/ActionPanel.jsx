import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CalendarDays, Link2, Plus, Users } from 'lucide-react';
import { Brand } from '@/components/ui';
import './ActionPanel.css';

export function ActionPanel({ onJoinCode }) {
  const [rawCode, setRawCode] = useState('');
  const cleanCode = rawCode.replace(/\s+/g, '').toUpperCase().slice(0, 6);
  const validCode = /^[A-HJ-NP-Z2-9]{6}$/.test(cleanCode);

  function submitJoin(event) {
    event.preventDefault();
    if (!validCode) return;
    onJoinCode(cleanCode);
  }

  return (
    <aside className="jp-action-panel" aria-label="Quick actions">
      <Link to="/score" className="jp-score-cta card-link">
        <div className="jp-score-cta-top">
          <span className="jp-score-plus" aria-hidden="true">
            <Plus size={20} strokeWidth={2.4} />
          </span>
          <ArrowUpRight size={20} strokeWidth={2} />
        </div>
        <div className="jp-score-cta-copy">
          <h2>Score a match</h2>
          <p>Live ball-by-ball · share a link, anyone can follow</p>
        </div>
        <span className="jp-score-watermark" aria-hidden="true">
          <Brand markOnly />
        </span>
      </Link>

      <div className="card jp-join-card">
        <div className="jp-join-head">
          <Link2 size={15} strokeWidth={2} />
          <span>Join a match</span>
        </div>
        <form className="jp-join-form" onSubmit={submitJoin}>
          <label htmlFor="join-match-input" className="sr-only">
            Enter match code
          </label>
          <input
            id="join-match-input"
            type="text"
            placeholder="JP4K2Q"
            maxLength={8}
            value={cleanCode}
            onChange={(event) => setRawCode(event.target.value)}
            autoCapitalize="characters"
            spellCheck={false}
          />
          <button type="submit" className="jp-btn jp-btn-white" disabled={!validCode}>
            Join
          </button>
        </form>
        <p className="caption">Ask the scorer for the 6-character code, or open their link.</p>
      </div>

      <div className="jp-mini-actions">
        <Link to="/score?schedule=1" className="card card-link jp-mini-action">
          <CalendarDays size={17} strokeWidth={2} />
          <strong>Schedule a match</strong>
          <small>Plan upcoming fixtures</small>
        </Link>
        <Link to="/teams/mine" className="card card-link jp-mini-action">
          <Users size={17} strokeWidth={2} />
          <strong>My teams</strong>
          <small>Squads &amp; invites</small>
        </Link>
      </div>
    </aside>
  );
}
