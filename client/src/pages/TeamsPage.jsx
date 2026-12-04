import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Check,
  ChevronRight,
  Pencil,
  Plus,
  Trash2,
  Trophy,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { playerRoles } from '@just-play/cricket';
import { api, errorText, idOf } from '@/api/apiClient';
import ImagePicker from '@/components/common/ImagePicker';
import { MatchCards, TeamMark } from '@/components/matches/MatchCard';
import { PlayerLookup } from '@/components/common/PlayerLookup';
import {
  Avatar,
  Ball,
  Bat,
  Button,
  Chip,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  PageHeading,
  PageSkeleton,
  SectionHeading,
  SelectField,
  Sheet,
} from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { useResource } from '@/hooks/useResource';
import { copyLink } from '@/utils/share';
import { useAuth } from '@/stores/authStore';
import { notify, notifyError } from '@/stores/uiStore';
import './TeamsPage.css';

export const rosterName = (player) => player.userId?.name || player.guestName || 'Player';
export const roleLabel = (role) => (role ? role[0].toUpperCase() + role.slice(1) : 'Player');

export function TeamForm({ initial, onSaved }) {
  const user = useAuth((state) => state.user);
  const [form, setForm] = useState({
    name: '',
    shortName: '',
    city: user?.city || '',
    logoUrl: '',
    ...initial,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = (key) => ({
    value: form[key],
    onChange: (event) => setForm((current) => ({ ...current, [key]: event.target.value })),
  });
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { name, shortName, city, logoUrl } = form;
      await onSaved(
        await api('/teams' + (initial ? '/' + initial._id : ''), {
          method: initial ? 'PATCH' : 'POST',
          body: { name, shortName, city, logoUrl },
        }),
      );
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="stack" onSubmit={save}>
      <Field label="Team name" required minLength={2} maxLength={70} {...field('name')} />
      <Field label="Short name" required minLength={2} maxLength={5} {...field('shortName')} />
      <Field label="City" required minLength={2} maxLength={80} {...field('city')} />
      <ImagePicker
        value={form.logoUrl}
        name={form.name}
        onChange={(logoUrl) => setForm((current) => ({ ...current, logoUrl }))}
        label="Upload logo"
      />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" busy={busy} className="button-block">
        {initial ? 'Save team' : 'Create team'}
      </Button>
    </form>
  );
}

export function RosterEditor({ team, onUpdate }) {
  const [guestName, setGuestName] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null);
  const [role, setRole] = useState('all-rounder');
  const [error, setError] = useState('');
  async function change(method, body, rosterId) {
    setBusy(true);
    setError('');
    try {
      onUpdate(
        await api('/teams/' + team._id + '/players' + (rosterId ? '/' + rosterId : ''), {
          method,
          body,
        }),
      );
      setGuestName('');
      setEdit(null);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <PlayerLookup
        onPick={(user) => {
          if (!busy) change('POST', { userId: user._id });
        }}
        onAddGuest={(name) => {
          if (!busy && name.trim().length >= 2) change('POST', { guestName: name.trim() });
        }}
        exclude={team.players?.map((player) => idOf(player.userId)).filter(Boolean)}
      />
      <form
        className="inline wrap roster-guest"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = guestName.trim();
          if (trimmed.length >= 2 && !busy) change('POST', { guestName: trimmed });
        }}
      >
        <Field
          label="Guest player’s name"
          value={guestName}
          onChange={(event) => setGuestName(event.target.value)}
          minLength={2}
          maxLength={70}
          required
        />
        <Button
          type="submit"
          variant="secondary"
          disabled={guestName.trim().length <= 1}
          busy={busy}
        >
          <Plus size={18} /> Add guest
        </Button>
      </form>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div>
        {team.players?.map((player) => (
          <div key={player._id} className="list-row">
            <Avatar person={player.userId || player} size={34} />
            <span className="list-row-text">
              <strong>{rosterName(player)}</strong>
              <small>{roleLabel(player.role)}</small>
            </span>
            {edit === player._id ? (
              <>
                <SelectField
                  label="Role"
                  value={role}
                  onChange={(event) => setRole(event.target.value)}
                >
                  {playerRoles.map((item) => (
                    <option key={item} value={item}>
                      {roleLabel(item)}
                    </option>
                  ))}
                </SelectField>
                <IconButton
                  label="Save role"
                  disabled={busy}
                  onClick={() => change('PATCH', { role }, player._id)}
                >
                  <Check />
                </IconButton>
              </>
            ) : (
              <IconButton
                label={'Edit ' + rosterName(player)}
                onClick={() => {
                  setEdit(player._id);
                  setRole(player.role);
                }}
              >
                <Pencil size={17} />
              </IconButton>
            )}
            <IconButton
              label={'Remove ' + rosterName(player)}
              disabled={busy}
              onClick={() => change('DELETE', undefined, player._id)}
            >
              <Trash2 size={17} />
            </IconButton>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function TeamsPage({ defaultMine = false }) {
  const { id } = useParams();
  return id ? <TeamDetail key={id} id={id} /> : <TeamsIndex defaultMine={defaultMine} />;
}
function TeamsIndex({ defaultMine = false }) {
  const user = useAuth((state) => state.user);
  const [query, setQuery] = useState('');
  const [mine, setMine] = useState(defaultMine);
  const [create, setCreate] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [limit, setLimit] = useState(20);
  const search = useDebounce(query.trim());
  const resource = useResource('/teams?' + new URLSearchParams({ q: search, mine, limit }), []);
  const navigate = useNavigate();
  async function submitJoin(event) {
    event.preventDefault();
    const clean = inviteCode.trim().toUpperCase();
    if (!clean) return;
    setJoining(true);
    try {
      const team = await api('/teams/join', { method: 'POST', body: { code: clean } });
      notify('Joined ' + team.name);
      setJoinOpen(false);
      setInviteCode('');
      navigate('/team/' + team._id);
    } catch (err) {
      notifyError(err);
    } finally {
      setJoining(false);
    }
  }
  return (
    <div className="page page-narrow stack">
      <PageHeading
        title={mine ? 'My teams' : 'Teams'}
        back="/"
        aside={
          <div className="inline">
            <Button
              variant="secondary"
              onClick={() => (user ? setJoinOpen(true) : navigate('/login?next=/teams/mine'))}
            >
              Join by code
            </Button>
            <Button onClick={() => (user ? setCreate(true) : navigate('/login?next=/teams/mine'))}>
              <Plus size={18} /> New team
            </Button>
          </div>
        }
      />
      <Field
        label="Find a team"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="inline">
        <Chip selected={!mine} onClick={() => setMine(false)}>
          All teams
        </Chip>
        <Chip selected={mine} onClick={() => setMine(true)}>
          My teams
        </Chip>
      </div>
      {resource.pending && !resource.data.length ? (
        <PageSkeleton />
      ) : resource.error ? (
        <ErrorState error={resource.error} retry={resource.reload} />
      ) : !resource.data.length ? (
        <EmptyState icon={UsersRound} title="No teams found" />
      ) : (
        <div className="card panel">
          {resource.data.map((team) => (
            <Link key={team._id} to={'/team/' + team._id} className="list-row">
              <TeamMark team={team} />
              <span className="list-row-text">
                <strong>{team.name}</strong>
                <small>
                  {team.city} · {team.rosterSize} players
                </small>
              </span>
              <ChevronRight size={18} />
            </Link>
          ))}
          {resource.data.length === limit && limit < 50 && (
            <Button variant="ghost" onClick={() => setLimit(Math.min(50, limit + 15))}>
              Load more teams
            </Button>
          )}
        </div>
      )}
      {create && (
        <Sheet title="Create team" onClose={() => setCreate(false)}>
          <TeamForm
            onSaved={(team) => {
              notify('Team created');
              navigate('/team/' + team._id);
            }}
          />
        </Sheet>
      )}
      {joinOpen && (
        <Sheet title="Join a team with a code" onClose={() => setJoinOpen(false)}>
          <form className="stack" onSubmit={submitJoin}>
            <Field
              label="Team invite code"
              required
              value={inviteCode}
              onChange={(event) => setInviteCode(event.target.value.toUpperCase())}
              placeholder="e.g. JP7K2M"
              maxLength={12}
            />
            <Button type="submit" busy={joining} className="button-block">
              Join team
            </Button>
          </form>
        </Sheet>
      )}
    </div>
  );
}

function TeamDetail({ id }) {
  const user = useAuth((state) => state.user);
  const team = useResource('/teams/' + id);
  const matches = useResource('/matches?team=' + id + '&limit=14', []);
  const record = useResource('/stats/teams/' + id);
  const [sheet, setSheet] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  if (team.pending && !team.data) return <PageSkeleton />;
  if (team.error)
    return (
      <div className="page">
        <ErrorState error={team.error} retry={team.reload} />
      </div>
    );
  if (!team.data) return null;
  const owner = user?._id === team.data.createdBy;
  const wins =
    record.data?.wins ?? matches.data.filter((match) => match.result?.winner === id).length;
  const losses =
    record.data?.losses ??
    matches.data.filter((match) => match.result?.winner && match.result.winner !== id).length;
  const ratio = wins + losses ? (wins / (wins + losses)) * 100 : 0;
  async function remove() {
    setBusy(true);
    try {
      await api('/teams/' + id, { method: 'DELETE' });
      notify('Team deleted');
      navigate('/teams');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  async function rotateInvite() {
    setBusy(true);
    try {
      const updated = await api(`/teams/${id}/invite-code/rotate`, { method: 'POST' });
      team.setData((cur) => ({ ...cur, inviteCode: updated.inviteCode }));
      notify('Invite code rotated');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page stack-lg">
      <PageHeading title={team.data.name} back="/teams" />
      <div className="card panel team-banner">
        <TeamMark team={team.data} size={86} />
        <div>
          <strong>{team.data.name}</strong>
          <p className="muted">
            {team.data.city} · {team.data.players.length} players
            {owner && team.data.inviteCode ? ` · Invite ${team.data.inviteCode}` : ''}
          </p>
        </div>
        <div className="team-record">
          <span style={{ '--ratio': ratio + '%' }}>
            <Trophy size={19} />
          </span>
          <p>
            <b>{wins}</b> wins
            <br />
            <b>{losses}</b> losses
          </p>
        </div>
        {owner && (
          <div className="team-edit inline wrap">
            {team.data.inviteCode && (
              <>
                <Button
                  variant="ghost"
                  onClick={() => copyLink(team.data.inviteCode).then(() => notify('Code copied'))}
                >
                  Copy code
                </Button>
                <Button variant="ghost" disabled={busy} onClick={rotateInvite}>
                  Rotate code
                </Button>
              </>
            )}
            <Button variant="secondary" onClick={() => setSheet('team')}>
              <Pencil size={18} /> Edit team
            </Button>
          </div>
        )}
      </div>
      <section>
        <SectionHeading
          title="Roster"
          action={
            owner && (
              <Button variant="ghost" onClick={() => setSheet('roster')}>
                <UserPlus size={18} /> Edit roster
              </Button>
            )
          }
        />
        {team.data.players.length ? (
          <div className="card panel">
            {team.data.players.map((player) => {
              const details = (
                <>
                  <Avatar person={player.userId || player} />
                  <span className="list-row-text">
                    <strong>{rosterName(player)}</strong>
                    <small>{roleLabel(player.role)}</small>
                  </span>
                  {player.role === 'bowler' ? <Ball size={19} /> : <Bat size={19} />}
                </>
              );
              return player.userId ? (
                <Link
                  key={player._id}
                  className="list-row"
                  to={'/player/' + player.userId.username}
                >
                  {details}
                </Link>
              ) : (
                <div className="list-row" key={player._id}>
                  {details}
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            title="No players on the roster"
            action={owner ? 'Add players' : undefined}
            onAction={() => setSheet('roster')}
          />
        )}
      </section>
      <section>
        <SectionHeading title="Recent matches" />
        {matches.pending ? (
          <PageSkeleton />
        ) : matches.error ? (
          <ErrorState error={matches.error} retry={matches.reload} />
        ) : matches.data.length ? (
          <MatchCards matches={matches.data} />
        ) : (
          <EmptyState title="No matches played yet" />
        )}
      </section>
      {sheet && (
        <Sheet
          title={
            sheet === 'team'
              ? 'Edit team'
              : sheet === 'roster'
                ? 'Edit roster'
                : 'Delete this team?'
          }
          onClose={() => setSheet('')}
        >
          {sheet === 'team' && (
            <div className="stack">
              <TeamForm
                initial={team.data}
                onSaved={() => {
                  team.reload();
                  setSheet('');
                  notify('Team updated');
                }}
              />
              <Button variant="danger" onClick={() => setSheet('delete')}>
                Delete team
              </Button>
            </div>
          )}
          {sheet === 'roster' && <RosterEditor team={team.data} onUpdate={team.setData} />}
          {sheet === 'delete' && (
            <Button variant="danger" busy={busy} className="button-block" onClick={remove}>
              Delete team
            </Button>
          )}
        </Sheet>
      )}
    </div>
  );
}
