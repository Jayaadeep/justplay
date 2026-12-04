import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, ChevronRight, Link2, Pencil, Plus, Trophy, X } from 'lucide-react';
import { api, errorText, idOf, matchPath } from '@/api/apiClient';
import { MatchCards, matchTitle, TeamMark } from '@/components/matches/MatchCard';
import {
  Button,
  Chip,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  PageHeading,
  PageSkeleton,
  SelectField,
  Sheet,
  Tabs,
} from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { useResource } from '@/hooks/useResource';
import { useAuth } from '@/stores/authStore';
import { notify, notifyError } from '@/stores/uiStore';
import { Leaderboard } from '@/pages/LeaderboardsPage';
import './TournamentsPage.css';

export default function TournamentsPage() {
  const { id } = useParams();
  return id ? <Tournament key={id} id={id} /> : <TournamentIndex />;
}

function TournamentIndex() {
  const user = useAuth((state) => state.user);
  const [query, setQuery] = useState('');
  const value = useDebounce(query.trim());
  const [page, setPage] = useState(0);
  const [create, setCreate] = useState(false);
  const resource = useResource(
    '/tournaments?' + new URLSearchParams({ q: value, skip: page * 15, limit: 15 }),
    [],
  );
  const navigate = useNavigate();
  return (
    <div className="page page-narrow stack">
      <PageHeading
        title="Tournaments"
        back="/matches"
        aside={
          <Button onClick={() => (user ? setCreate(true) : navigate('/login?next=/tournaments'))}>
            <Plus size={17} /> New tournament
          </Button>
        }
      />
      <Field
        label="Find a tournament"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPage(0);
        }}
      />
      {resource.pending ? (
        <PageSkeleton />
      ) : resource.error ? (
        <ErrorState error={resource.error} retry={resource.reload} />
      ) : resource.data.length ? (
        <div className="card panel">
          {resource.data.map((item) => (
            <Link to={'/tournament/' + item._id} key={item._id} className="list-row">
              <span className="quick-action-icon">
                <Trophy size={20} />
              </span>
              <span className="list-row-text">
                <strong>{item.name}</strong>
                <small>
                  {item.format} · {item.teams.length} teams
                </small>
              </span>
              <ChevronRight size={17} />
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState icon={Trophy} title="No tournaments found" />
      )}
      {(page > 0 || resource.data.length === 15) && (
        <div className="spread">
          <Button variant="secondary" onClick={() => setPage(page - 1)} disabled={!page}>
            Previous
          </Button>
          <Button
            variant="secondary"
            onClick={() => setPage(page + 1)}
            disabled={resource.data.length < 15}
          >
            Next
          </Button>
        </div>
      )}
      {create && (
        <Sheet title="Create tournament" onClose={() => setCreate(false)}>
          <TournamentForm
            onSaved={(item) => {
              notify('Tournament created');
              navigate('/tournament/' + item._id);
            }}
          />
        </Sheet>
      )}
    </div>
  );
}

function Tournament({ id }) {
  const resource = useResource('/tournaments/' + id);
  const item = resource.data;
  const [tab, setTab] = useState('Matches');
  const [sheet, setSheet] = useState('');
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const matches = useResource(
    '/matches?' + new URLSearchParams({ tournamentId: id, limit: 12, skip: page * 12 }),
    [],
  );
  const table = useResource(tab === 'Points Table' ? '/tournaments/' + id + '/table' : null, []);
  const available = useResource(sheet === 'attach' ? '/matches?mine=scoring&limit=50' : null, []);
  const user = useAuth((state) => state.user);
  const owner = user && item?.createdBy === user._id;
  const navigate = useNavigate();
  if (!item)
    return resource.error ? (
      <div className="page">
        <ErrorState error={resource.error} retry={resource.reload} />
      </div>
    ) : (
      <PageSkeleton />
    );
  const member = (teamId) => item.teams.some((team) => team._id === teamId);
  async function attach(match, adding) {
    setBusy(true);
    try {
      await api('/tournaments/' + id + '/matches' + (adding ? '' : '/' + match._id), {
        method: adding ? 'POST' : 'DELETE',
        body: adding ? { matchId: match._id } : undefined,
      });
      notify(adding ? 'Match attached' : 'Match detached');
      matches.reload();
      table.reload();
      setSheet('');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      await api('/tournaments/' + id, { method: 'DELETE' });
      notify('Tournament deleted');
      navigate('/tournaments');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  const candidates = available.data.filter(
    (match) =>
      member(idOf(match.teamA)) &&
      member(idOf(match.teamB)) &&
      (!match.tournamentId || match.tournamentId === id) &&
      match.canScore,
  );
  return (
    <div className="page stack">
      <PageHeading title="Tournament" back="/tournaments" />
      <div className="card panel tournament-hero">
        <div className="empty-art">
          <Trophy size={27} />
        </div>
        <div>
          <Chip selected>{item.format === 'league' ? 'League' : 'Knockout'}</Chip>
          <h1>{item.name}</h1>
        </div>
        {owner && (
          <IconButton label="Edit tournament" onClick={() => setSheet('edit')}>
            <Pencil />
          </IconButton>
        )}
      </div>
      <div className="chip-scroll">
        {item.teams.map((team) => (
          <Chip key={team._id} to={'/team/' + team._id}>
            <TeamMark team={team} size={24} /> {team.shortName}
          </Chip>
        ))}
      </div>
      <Tabs items={['Matches', 'Points Table', 'Leaderboard']} value={tab} onChange={setTab} />
      {tab === 'Matches' && (
        <div className="stack">
          {owner && (
            <Button variant="secondary" onClick={() => setSheet('attach')}>
              <Link2 size={18} /> Manage matches
            </Button>
          )}
          {matches.pending ? (
            <PageSkeleton />
          ) : matches.error ? (
            <ErrorState error={matches.error} retry={matches.reload} />
          ) : matches.data.length ? (
            <MatchCards matches={matches.data} />
          ) : (
            <EmptyState
              title="No fixtures attached yet"
              action={owner ? 'Attach a match' : undefined}
              onAction={() => setSheet('attach')}
            />
          )}
          {(page > 0 || matches.data.length === 12) && (
            <div className="spread">
              <Button variant="secondary" disabled={!page} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={matches.data.length < 12}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </div>
      )}
      {tab === 'Points Table' &&
        (table.pending ? (
          <PageSkeleton />
        ) : table.error ? (
          <ErrorState error={table.error} retry={table.reload} />
        ) : (
          <div className="card points-wrap">
            <table className="points-table">
              <caption className="sr-only">Tournament standings</caption>
              <thead>
                <tr>
                  {['Team', 'P', 'W', 'L', 'T', 'NR', 'Pts', 'NRR'].map((label) => (
                    <th scope="col" key={label}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.data.map((row, index) => (
                  <tr key={row.team._id} className={index < 2 ? 'top-rank' : ''}>
                    <th scope="row">
                      <Link to={'/team/' + row.team._id} className="inline">
                        <TeamMark team={row.team} size={27} /> {row.team.shortName}
                      </Link>
                    </th>
                    <td>{row.played}</td>
                    <td>{row.wins}</td>
                    <td>{row.losses}</td>
                    <td>{row.ties}</td>
                    <td>{row.noResults}</td>
                    <td>
                      <strong>{row.points}</strong>
                    </td>
                    <td>
                      {row.netRunRate > 0 ? '+' : ''}
                      {row.netRunRate.toFixed(3)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      {tab === 'Leaderboard' && <Leaderboard tournamentId={id} />}
      {sheet && (
        <Sheet
          title={
            sheet === 'edit'
              ? 'Edit tournament'
              : sheet === 'delete'
                ? 'Delete this tournament?'
                : 'Manage tournament matches'
          }
          onClose={() => setSheet('')}
        >
          {sheet === 'edit' && (
            <div className="stack">
              <TournamentForm
                saved={item}
                onSaved={() => {
                  setSheet('');
                  resource.reload();
                  notify('Tournament updated');
                }}
              />
              <Button variant="danger" onClick={() => setSheet('delete')}>
                Delete tournament
              </Button>
            </div>
          )}
          {sheet === 'delete' && (
            <div className="stack">
              <p>The matches will stay available as standalone fixtures.</p>
              <Button variant="danger" busy={busy} onClick={remove}>
                Delete tournament
              </Button>
            </div>
          )}
          {sheet === 'attach' &&
            (available.pending ? (
              <PageSkeleton />
            ) : available.error ? (
              <ErrorState error={available.error} retry={available.reload} />
            ) : candidates.length ? (
              candidates.map((match) => (
                <div className="list-row" key={match._id}>
                  <Link to={matchPath(match)} className="list-row-text">
                    <strong>{matchTitle(match)}</strong>
                    <small>{match.venue}</small>
                  </Link>
                  <Button
                    variant={match.tournamentId ? 'secondary' : 'primary'}
                    busy={busy}
                    onClick={() => attach(match, !match.tournamentId)}
                  >
                    {match.tournamentId ? 'Detach' : 'Attach'}
                  </Button>
                </div>
              ))
            ) : (
              <EmptyState
                icon={Link2}
                title="No eligible matches"
                detail="Create a match between two teams in this tournament."
                action="Create match"
                to="/score"
              />
            ))}
        </Sheet>
      )}
    </div>
  );
}

function TournamentForm({ saved, onSaved }) {
  const [name, setName] = useState(saved?.name || '');
  const [format, setFormat] = useState(saved?.format || 'league');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(saved?.teams || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const value = useDebounce(query);
  const teams = useResource('/teams?limit=30&q=' + encodeURIComponent(value), []);
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSaved(
        await api('/tournaments' + (saved ? '/' + saved._id : ''), {
          method: saved ? 'PATCH' : 'POST',
          body: { name, format, teams: selected.map(idOf) },
        }),
      );
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  function flip(team) {
    setSelected(
      selected.some((item) => item._id === team._id)
        ? selected.filter((item) => item._id !== team._id)
        : [...selected, team],
    );
  }
  return (
    <form className="stack" onSubmit={save}>
      <Field
        label="Tournament name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={100}
        required
      />
      <SelectField
        label="Format"
        value={format}
        onChange={(event) => setFormat(event.target.value)}
      >
        <option value="league">League</option>
        <option value="knockout">Knockout</option>
      </SelectField>
      <Field
        label="Find teams"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="inline wrap">
        {selected.map((team) => (
          <Chip key={team._id} selected onClick={() => flip(team)}>
            {team.name} <X size={13} />
          </Chip>
        ))}
      </div>
      {teams.pending ? (
        <PageSkeleton />
      ) : teams.error ? (
        <ErrorState error={teams.error} retry={teams.reload} />
      ) : (
        <div className="tournament-team-options">
          {teams.data.map((team) => (
            <button
              className="list-row"
              type="button"
              key={team._id}
              onClick={() => flip(team)}
              aria-pressed={selected.some((item) => item._id === team._id)}
            >
              <TeamMark team={team} size={32} />
              <span className="list-row-text">
                <strong>{team.name}</strong>
                <small>{team.city}</small>
              </span>
              {selected.some((item) => item._id === team._id) ? (
                <Check className="text-green" size={18} />
              ) : (
                <Plus size={18} />
              )}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <Button
        type="submit"
        busy={busy}
        disabled={name.trim().length < 2 || selected.length < 2 || selected.length > 32}
      >
        {saved ? 'Save tournament' : 'Create tournament'}
      </Button>
    </form>
  );
}
