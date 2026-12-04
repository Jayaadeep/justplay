import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Trophy } from 'lucide-react';
import { api } from '@/api/apiClient';
import { notify, notifyError } from '@/stores/uiStore';
import { formatDate } from '@/components/matches/MatchCard';
import { Button, Sheet, Skeleton } from '@/components/ui';
import './TournamentsNearbyCard.css';

function tournamentBadge(item) {
  if (item.status === 'Live') return { label: 'Live', cls: 'live' };
  if (item.status === 'Completed' || item.status === 'completed')
    return { label: 'Completed', cls: 'done' };
  if (item.registrationOpen || item.status === 'Register')
    return { label: 'Register', cls: 'register' };
  if (item.status === 'Ongoing') return { label: 'Ongoing', cls: 'ongoing' };
  return { label: 'Upcoming', cls: 'upcoming' };
}

export function TournamentsNearbyCard({ items = [], user, loading, error, onRetry, onRegistered }) {
  const [registerTarget, setRegisterTarget] = useState(null);
  const [myTeams, setMyTeams] = useState([]);
  const [teamsLoading, setTeamsLoading] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function openRegister(item, event) {
    event.preventDefault();
    event.stopPropagation();
    if (!user) {
      notifyError(new Error('Sign in to register a team.'));
      return;
    }
    setRegisterTarget(item);
    setSelectedTeam('');
    setTeamsLoading(true);
    try {
      const teams = await api('/teams/mine');
      const existing = new Set((item.teams || []).map((t) => String(t._id || t)));
      const eligible = (teams || []).filter((t) => !existing.has(String(t._id)));
      setMyTeams(eligible);
      if (eligible[0]) setSelectedTeam(eligible[0]._id);
    } catch (err) {
      notifyError(err);
      setMyTeams([]);
    } finally {
      setTeamsLoading(false);
    }
  }

  async function submitRegister(event) {
    event.preventDefault();
    if (!registerTarget || !selectedTeam) return;
    setSubmitting(true);
    try {
      await api(`/tournaments/${registerTarget._id}/register`, {
        method: 'POST',
        body: { teamId: selectedTeam },
      });
      notify('Team registered');
      setRegisterTarget(null);
      onRegistered?.();
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="card jp-side-card stack" aria-label="Tournaments">
      <div className="jp-side-head">
        <h2>Tournaments</h2>
        <Link to="/tournaments" className="jp-text-link">
          See all →
        </Link>
      </div>

      {loading ? (
        <Skeleton className="jp-side-skeleton" />
      ) : error ? (
        <div className="jp-section-error-inline">
          <p>{error.message || 'Could not load tournaments.'}</p>
          <button type="button" className="jp-btn jp-btn-outline" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : items.length ? (
        <div className="jp-tourn-list">
          {items.map((item) => {
            const badge = tournamentBadge(item);
            const canReg = item.registrationOpen && badge.label === 'Register';
            return (
              <div key={item._id} className="jp-tourn-row-wrap">
                <Link to={'/tournament/' + item._id} className="jp-tourn-row">
                  <span className="jp-tourn-icon" aria-hidden="true">
                    <Trophy size={16} strokeWidth={2} />
                  </span>
                  <span className="jp-tourn-copy">
                    <strong>{item.name}</strong>
                    <small>
                      <span className="mono">{item.teams?.length || 0}</span> teams ·{' '}
                      {item.format || `${item.oversPerInnings || 20} overs`}
                      {item.city ? ` · ${item.city}` : ''}
                      {item.startDate ? ` · ${formatDate(item.startDate)}` : ''}
                    </small>
                  </span>
                  <span className={'jp-tourn-status ' + badge.cls}>{badge.label}</span>
                </Link>
                {canReg && (
                  <button
                    type="button"
                    className="jp-btn jp-btn-outline jp-btn-xs jp-tourn-reg-btn"
                    onClick={(e) => openRegister(item, e)}
                  >
                    Register team
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="jp-side-empty">
          <p>No tournaments scheduled yet.</p>
          <Link to="/tournaments" className="jp-text-link">
            Create tournament →
          </Link>
        </div>
      )}

      {registerTarget && (
        <Sheet
          title={`Register for ${registerTarget.name}`}
          onClose={() => setRegisterTarget(null)}
        >
          {teamsLoading ? (
            <Skeleton className="jp-side-skeleton" />
          ) : !myTeams.length ? (
            <div className="stack">
              <p className="muted">
                You don&apos;t have an eligible team to register yet. Create a team first.
              </p>
              <Link
                to="/teams/mine"
                className="jp-btn jp-btn-green"
                onClick={() => setRegisterTarget(null)}
              >
                Go to My teams
              </Link>
            </div>
          ) : (
            <form className="stack" onSubmit={submitRegister}>
              <label className="jp-field-label" htmlFor="jp-tourn-team">
                Choose team
              </label>
              <select
                id="jp-tourn-team"
                className="jp-input"
                value={selectedTeam}
                onChange={(e) => setSelectedTeam(e.target.value)}
              >
                {myTeams.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} ({t.shortName})
                  </option>
                ))}
              </select>
              <Button type="submit" disabled={submitting || !selectedTeam}>
                {submitting ? 'Registering...' : 'Register team'}
              </Button>
            </form>
          )}
        </Sheet>
      )}
    </section>
  );
}
