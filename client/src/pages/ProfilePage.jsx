import { useState } from 'react';
import {
  Link,
  matchPath,
  Navigate,
  parsePath,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import {
  ArrowRight,
  Check,
  ChevronRight,
  Globe,
  LogOut,
  MapPin,
  Settings,
  Share2,
  Shield,
  Trophy,
  UserRound,
} from 'lucide-react';
import { playerRoles } from '@just-play/cricket';
import { api, errorText, internalPath } from '@/api/apiClient';
import { shareLink } from '@/utils/share';
import ImagePicker from '@/components/common/ImagePicker';
import { MatchCards } from '@/components/matches/MatchCard';
import { MomentGrid } from '@/components/moments/MomentGrid';
import {
  AnimatedNumber,
  Avatar,
  Ball,
  Bat,
  Brand,
  Button,
  Confetti,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  PageHeading,
  PageSkeleton,
  SelectField,
  Sheet,
  Tabs,
  Toggle,
} from '@/components/ui';
import { useResource } from '@/hooks/useResource';
import { useAuth } from '@/stores/authStore';
import { usePrefs } from '@/stores/preferencesStore';
import { notify, notifyError } from '@/stores/uiStore';
import './ProfilePage.css';

export const roleName = (role) => (role ? role[0].toUpperCase() + role.slice(1) : 'Player');
const roleIcons = [Bat, Ball, Trophy, Shield];
const matchPageSize = 12;
const peoplePageSize = 20;

export default function ProfilePage({ mode = 'view' }) {
  const user = useAuth((state) => state.user);
  const ready = useAuth((state) => state.ready);
  const { id } = useParams();
  if (mode === 'setup') return <ProfileSetup key={user._id} user={user} />;
  if (mode === 'edit') return <EditForm key={user._id} user={user} />;
  if (mode === 'settings') return <Preferences user={user} />;
  if (!ready) return <PageSkeleton />;
  if (!id && !user)
    return (
      <div className="page page-narrow stack">
        <PageHeading title="Your profile" />
        <EmptyState
          icon={UserRound}
          title="Make it your game"
          detail="Sign in to score matches, follow your club and save Moments."
          action="Sign in"
          to="/login?next=/profile"
        />
        <Button to="/register?next=/profile" variant="secondary">
          Create an account
        </Button>
      </div>
    );
  const identifier = id || user._id;
  return (
    <PlayerProfile key={identifier + ':' + (user?._id || '')} identifier={identifier} user={user} />
  );
}

function PlayerProfile({ identifier, user }) {
  const profile = useResource('/users/' + encodeURIComponent(identifier));
  if (profile.error)
    return (
      <div className="page page-narrow">
        <ErrorState error={profile.error} retry={profile.reload} />
      </div>
    );
  const player = profile.data;
  if (!player) return <PageSkeleton />;
  const own = player._id === user?._id;
  return (
    <ProfileView
      player={player}
      own={own}
      user={user}
      onFollow={(updated) => profile.setData((current) => ({ ...current, ...updated }))}
    />
  );
}

function ProfileView({ player, own, user, onFollow }) {
  const [tab, setTab] = useState('Matches');
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState('');
  const career = useResource('/stats/players/' + player._id);
  const { pathname, search } = useLocation();
  const navigate = useNavigate();

  async function toggleFollow() {
    if (!user) return navigate('/login?next=' + encodeURIComponent(pathname + search));
    setBusy(true);
    try {
      const result = await api('/users/' + player._id + '/follow', {
        method: player.following ? 'DELETE' : 'POST',
      });
      onFollow(result);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  async function share() {
    const url = new URL('/player/' + player._id, window.location.origin).href;
    try {
      await shareLink(player.name + ' on Just Play', url);
    } catch (error) {
      notifyError(error);
    }
  }
  const totals = [
    ['Matches', career.data?.matches],
    ['Runs', career.data?.batting?.runs],
    ['Wickets', career.data?.bowling?.wickets],
  ];
  return (
    <div className="page page-narrow stack">
      <div className="profile-card card">
        <div className="profile-cover">
          {own && (
            <IconButton label="Settings" to="/settings">
              <Settings />
            </IconButton>
          )}
        </div>
        <div className="profile-identity">
          <Avatar person={player} size={88} ring />
          <div className="profile-buttons">
            {own ? (
              <Button variant="secondary" to="/profile/edit">
                Edit profile
              </Button>
            ) : (
              <Button
                variant={player.following ? 'secondary' : 'primary'}
                onClick={toggleFollow}
                busy={busy}
                aria-pressed={player.following}
              >
                {player.following ? 'Following' : 'Follow'}
              </Button>
            )}
            <IconButton label="Share profile" onClick={share}>
              <Share2 />
            </IconButton>
          </div>
          <h1>{player.name}</h1>
          <p className="muted">@{player.username}</p>
          <div className="profile-bits">
            <span className="chip chip-selected">{roleName(player.playerRole)}</span>
            {player.city && (
              <span className="inline muted">
                <MapPin size={15} />
                {player.city}
              </span>
            )}
          </div>
          {player.bio && <p>{player.bio}</p>}
          <div className="profile-social">
            <button type="button" onClick={() => setList('followers')}>
              <strong>{player.followersCount ?? 0}</strong> Followers
            </button>
            <button type="button" onClick={() => setList('following')}>
              <strong>{player.followingCount ?? 0}</strong> Following
            </button>
          </div>
          {own && !user.profileComplete && (
            <Link to="/profile/setup?next=/profile" className="card panel stack-sm">
              <div className="spread">
                <strong style={{ fontSize: 13 }}>Finish your player card</strong>
                <span className="caption text-green">1 step left →</span>
              </div>
              <span className="progress">
                <span style={{ '--progress': '65%' }} />
              </span>
            </Link>
          )}
        </div>
        <div className="profile-stats">
          {totals.map(([title, value]) => (
            <div key={title}>
              <strong>{value == null ? '—' : <AnimatedNumber value={value} />}</strong>
              <small>{title}</small>
            </div>
          ))}
        </div>
      </div>
      <Tabs items={['Matches', 'Stats', 'Moments']} value={tab} onChange={setTab} />
      <div className="stack" role="tabpanel" aria-label={tab} tabIndex={0}>
        {tab === 'Matches' ? (
          <ProfileMatches playerId={player._id} />
        ) : tab === 'Moments' ? (
          <ProfileMoments playerId={player._id} own={own} />
        ) : (
          <ProfileStats career={career} />
        )}
      </div>
      {list && (
        <Sheet title={list === 'followers' ? 'Followers' : 'Following'} onClose={() => setList('')}>
          <ProfilePeople
            key={list}
            playerId={player._id}
            list={list}
            onSelect={() => setList('')}
          />
        </Sheet>
      )}
    </div>
  );
}

function ProfileMoments({ playerId, own = false }) {
  const moments = useResource('/moments?userId=' + encodeURIComponent(playerId) + '&limit=24');
  if (moments.pending && !moments.data) return <PageSkeleton />;
  if (moments.error) return <ErrorState error={moments.error} retry={moments.reload} />;
  return (
    <MomentGrid
      items={moments.data?.items || []}
      emptyTitle="No Moments shared yet"
      action={own ? 'Upload a Moment' : undefined}
      to={own ? '/moments/upload' : undefined}
    />
  );
}

function ProfileMatches({ playerId }) {
  const [page, setPage] = useState(0);
  const matches = useResource(
    '/matches?' +
      new URLSearchParams({
        player: playerId,
        skip: page * matchPageSize,
        limit: matchPageSize + 1,
      }),
    [],
  );
  return (
    <>
      {matches.pending ? (
        <PageSkeleton />
      ) : matches.error ? (
        <ErrorState error={matches.error} retry={matches.reload} />
      ) : matches.data.length ? (
        <MatchCards matches={matches.data.slice(0, matchPageSize)} />
      ) : (
        <EmptyState icon={Trophy} title="No matches to show" />
      )}
      <ProfilePagination
        page={page}
        setPage={setPage}
        pending={matches.pending}
        hasMore={matches.data.length > matchPageSize}
      />
    </>
  );
}

function ProfilePeople({ playerId, list, onSelect }) {
  const [page, setPage] = useState(0);
  const query = new URLSearchParams({ skip: page * peoplePageSize, limit: peoplePageSize + 1 });
  const people = useResource('/users/' + playerId + '/' + list + '?' + query, []);
  return (
    <>
      {people.pending ? (
        <PageSkeleton />
      ) : people.error ? (
        <ErrorState error={people.error} retry={people.reload} />
      ) : people.data.length ? (
        people.data.slice(0, peoplePageSize).map((person) => (
          <Link
            className="list-row"
            key={person._id}
            to={'/player/' + person._id}
            onClick={onSelect}
          >
            <Avatar person={person} />
            <span className="list-row-text">
              <strong>{person.name}</strong>
              <small>@{person.username}</small>
            </span>
            <ChevronRight size={18} />
          </Link>
        ))
      ) : (
        <EmptyState title="No players to show yet" />
      )}
      <ProfilePagination
        page={page}
        setPage={setPage}
        pending={people.pending}
        hasMore={people.data.length > peoplePageSize}
      />
    </>
  );
}

function ProfilePagination({ page, setPage, pending, hasMore }) {
  if (!page && !hasMore) return null;
  return (
    <div className="spread">
      <Button variant="secondary" disabled={pending || !page} onClick={() => setPage(page - 1)}>
        Previous
      </Button>
      <Button variant="secondary" disabled={pending || !hasMore} onClick={() => setPage(page + 1)}>
        Next
      </Button>
    </div>
  );
}

const formatRate = (value) => value?.toFixed(2);

function ProfileStats({ career }) {
  if (career.pending) return <PageSkeleton />;
  if (career.error) return <ErrorState error={career.error} retry={career.reload} />;
  if (!career.data?.matches)
    return (
      <EmptyState
        icon={Trophy}
        title="No career stats yet"
        detail="Stats appear after a scored public match is completed."
      />
    );
  const { batting = {}, bowling = {}, fielding = {} } = career.data;
  const runGoals = [50, 100, 250, 500, 1000, 2500, 5000];
  const wicketGoals = [5, 10, 25, 50, 100, 250];
  const nextRuns = runGoals.find((g) => g > (batting.runs || 0)) || 5000;
  const nextWickets = wicketGoals.find((g) => g > (bowling.wickets || 0)) || 250;
  const runPct = Math.min(100, Math.round(((batting.runs || 0) / nextRuns) * 100));
  const wicketPct = Math.min(100, Math.round(((bowling.wickets || 0) / nextWickets) * 100));
  return (
    <>
      <section className="card panel stack-sm">
        <h2>Next milestones</h2>
        <div className="stack-sm">
          <div className="spread">
            <span className="caption">Batting runs</span>
            <strong className="num" style={{ fontSize: 13 }}>
              {batting.runs || 0} / {nextRuns}
            </strong>
          </div>
          <span className="progress">
            <span style={{ '--progress': runPct + '%' }} />
          </span>
        </div>
        <div className="stack-sm">
          <div className="spread">
            <span className="caption">Bowling wickets</span>
            <strong className="num" style={{ fontSize: 13 }}>
              {bowling.wickets || 0} / {nextWickets}
            </strong>
          </div>
          <span className="progress">
            <span style={{ '--progress': wicketPct + '%' }} />
          </span>
        </div>
      </section>
      <StatGroup
        title="Batting"
        rows={[
          ['Innings', batting.innings],
          ['Runs', batting.runs],
          ['Highest score', batting.highest],
          ['Average', formatRate(batting.average)],
          ['Strike rate', formatRate(batting.strikeRate)],
          ['Balls faced', batting.balls],
          ['Fours', batting.fours],
          ['Sixes', batting.sixes],
          ['Fifties', batting.fifties],
          ['Hundreds', batting.hundreds],
        ]}
      />
      <StatGroup
        title="Bowling"
        rows={[
          ['Wickets', bowling.wickets],
          ['Best figures', bowling.best],
          ['Economy', formatRate(bowling.economy)],
          ['Maidens', bowling.maidens],
          ['Runs conceded', bowling.runs],
          ['Legal balls', bowling.legalBalls],
        ]}
      />
      <StatGroup
        title="Fielding"
        rows={[
          ['Catches', fielding.catches],
          ['Stumpings', fielding.stumpings],
          ['Run-outs', fielding.runOuts],
        ]}
      />
    </>
  );
}

function StatGroup({ title, rows }) {
  return (
    <section className="card panel stack-sm">
      <h2>{title}</h2>
      <dl className="profile-numbers">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value ?? '—'}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function EditForm({ user }) {
  const update = useAuth((state) => state.update);
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: user.name,
    username: user.username,
    city: user.city || '',
    bio: user.bio || '',
    playerRole: user.playerRole || 'all-rounder',
    avatarUrl: user.avatarUrl || '',
  });
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = (key) => ({
    value: form[key],
    disabled: busy,
    onChange: (event) => {
      const { value } = event.target;
      setForm((current) => ({ ...current, [key]: value }));
      setError('');
    },
  });
  async function save(event) {
    event.preventDefault();
    if (busy || uploading) return;
    setBusy(true);
    setError('');
    try {
      await update(form);
      notify('Profile updated');
      navigate('/profile', { replace: true });
    } catch (failure) {
      setError(
        failure.response?.data?.error?.code === 'DUPLICATE'
          ? 'That username is already taken.'
          : errorText(failure),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page page-narrow">
      <PageHeading title="Edit profile" back="/profile" />
      <form className="card panel stack" onSubmit={save}>
        <ImagePicker
          value={form.avatarUrl}
          name={form.name}
          disabled={busy}
          onUploadingChange={setUploading}
          onChange={(avatarUrl) => setForm((current) => ({ ...current, avatarUrl }))}
        />
        <Field
          label="Full name"
          autoComplete="name"
          required
          minLength={2}
          maxLength={60}
          {...input('name')}
        />
        <Field
          label="Username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          minLength={3}
          maxLength={28}
          pattern="[A-Za-z0-9_]{3,28}"
          title="Use 3 to 28 letters, numbers, or underscores."
          {...input('username')}
        />
        <Field label="City" maxLength={80} {...input('city')} />
        <SelectField label="Player role" {...input('playerRole')}>
          {playerRoles.map((role) => (
            <option value={role} key={role}>
              {roleName(role)}
            </option>
          ))}
        </SelectField>
        <Field label="Bio" textarea maxLength={240} {...input('bio')} />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" busy={busy} disabled={uploading}>
          Save profile
        </Button>
      </form>
    </div>
  );
}

function ProfileSetup({ user }) {
  const update = useAuth((state) => state.update);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [alreadyComplete] = useState(Boolean(user.profileComplete));
  const [step, setStep] = useState(1);
  const [role, setRole] = useState('');
  const [city, setCity] = useState(user.city || '');
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl || '');
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestedNext = internalPath(params.get('next'), alreadyComplete ? '/profile' : '/');
  const next = matchPath('/profile/setup', parsePath(requestedNext).pathname)
    ? '/profile'
    : requestedNext;

  async function save(event) {
    event.preventDefault();
    if (busy || uploading || !role) return;
    if (step === 1) return setStep(2);
    if (step !== 2 || !city.trim()) return;
    setBusy(true);
    setError('');
    try {
      await update({ playerRole: role, city, avatarUrl, profileComplete: true });
      setStep(3);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  if (alreadyComplete) return <Navigate to={next} replace />;
  return (
    <main className="account-stage" id="main-content" tabIndex={-1}>
      <div className="account-top">
        <Link to="/">
          <Brand />
        </Link>
      </div>
      <form className="setup-form card panel stack-lg" onSubmit={save}>
        <span
          className="progress"
          aria-label={'Step ' + Math.min(step, 2) + ' of 2'}
          style={{ '--progress': step === 1 ? '50%' : '100%' }}
        >
          <span />
        </span>
        {step < 3 && (
          <div className="stack-sm">
            <p className="caption">Step {step} of 2</p>
            <h1>{step === 1 ? 'How do you play?' : 'Where do you play?'}</h1>
            <p className="muted">
              {step === 1
                ? 'Choose your main role on the field.'
                : 'Add your city to find nearby matches.'}
            </p>
          </div>
        )}
        {step === 1 && (
          <div className="setup-roles">
            {playerRoles.map((item, index) => {
              const Icon = roleIcons[index];
              return (
                <Button
                  key={item}
                  variant="secondary"
                  className={'role-card ' + (item === role ? 'selected' : '')}
                  aria-pressed={item === role}
                  onClick={() => setRole(item)}
                >
                  <Icon />
                  <span>{roleName(item)}</span>
                </Button>
              );
            })}
          </div>
        )}
        {step === 2 && (
          <>
            <Field
              label="City"
              value={city}
              disabled={busy}
              maxLength={80}
              required
              onChange={(event) => {
                setCity(event.target.value);
                setError('');
              }}
            />
            <ImagePicker
              value={avatarUrl}
              name={user.name}
              disabled={busy}
              onUploadingChange={setUploading}
              onChange={setAvatarUrl}
              label="Add an avatar"
            />
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {step < 3 && (
          <div className="stack-sm">
            <Button
              type="submit"
              busy={busy}
              disabled={uploading || !role || (step === 2 && !city.trim())}
            >
              {step === 1 ? 'Next' : 'Finish setup'} <ArrowRight size={18} />
            </Button>
            {step === 2 && (
              <Button
                variant="ghost"
                disabled={busy || uploading}
                onClick={() => {
                  setStep(1);
                  setError('');
                }}
              >
                Back
              </Button>
            )}
          </div>
        )}
        {step === 3 && (
          <div className="setup-done">
            <Confetti />
            <span>
              <Check />
            </span>
            <h1>You’re in!</h1>
            <Button onClick={() => navigate(next, { replace: true })}>
              Let’s play <ArrowRight size={18} />
            </Button>
          </div>
        )}
      </form>
    </main>
  );
}

function Preferences({ user }) {
  const theme = usePrefs((state) => state.theme);
  const setTheme = usePrefs((state) => state.setTheme);
  const update = useAuth((state) => state.update);
  const logout = useAuth((state) => state.logout);
  const clear = useAuth((state) => state.clear);
  const [confirm, setConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [pwdSheet, setPwdSheet] = useState(false);
  const [curPassword, setCurPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [emailSheet, setEmailSheet] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  async function preference(key, value) {
    try {
      await update({ preferences: { [key]: value } });
    } catch (error) {
      notifyError(error);
    }
  }
  async function changePassword(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api('/users/me/password', {
        method: 'POST',
        body: { currentPassword: curPassword, newPassword },
      });
      setPwdSheet(false);
      setCurPassword('');
      setNewPassword('');
      notify('Password updated');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  async function sendEmailVerification(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await api('/users/me/email', {
        method: 'POST',
        body: { email: recoveryEmail.trim(), password: emailPassword },
      });
      setEmailSheet(false);
      setRecoveryEmail('');
      setEmailPassword('');
      notify(res.message || 'Check your inbox to verify your email');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  async function leave(remove) {
    setBusy(true);
    try {
      if (remove) {
        await api('/users/me', { method: 'DELETE', body: { password: deletePassword } });
        clear();
      } else await logout();
      notify(remove ? 'Account deleted' : 'Signed out');
      navigate('/', { replace: true });
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page page-narrow stack">
      <PageHeading title="Settings" back="/profile" />
      <section className="card panel stack">
        <SelectField label="Theme" value={theme} onChange={(event) => setTheme(event.target.value)}>
          <option value="system">System</option>
          <option value="dark">Dark</option>
          <option value="light">Light</option>
        </SelectField>
        <div className="list-row">
          <Globe size={20} />
          <span className="list-row-text">
            <strong>Language</strong>
            <small>English</small>
          </span>
        </div>
        {user && (
          <>
            <Toggle
              label="Notifications"
              description="For likes, comments, follows and tags"
              checked={user.preferences?.notifications ?? true}
              onChange={(value) => preference('notifications', value)}
            />
            <Toggle
              label="Public matches by default"
              description="Anyone can watch a public match"
              checked={user.preferences?.publicMatches ?? true}
              onChange={(value) => preference('publicMatches', value)}
            />
            {!user.email && (
              <Button variant="secondary" onClick={() => setEmailSheet(true)}>
                Add recovery email
              </Button>
            )}
            <Button variant="secondary" onClick={() => setPwdSheet(true)}>
              Change password
            </Button>
            <Button variant="secondary" busy={busy} onClick={() => leave(false)}>
              <LogOut size={18} /> Log out
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setDeletePassword('');
                setConfirm(true);
              }}
            >
              Delete account
            </Button>
          </>
        )}
      </section>
      <Button variant="ghost" to="/welcome">
        Replay onboarding
      </Button>
      {pwdSheet && (
        <Sheet title="Change password" onClose={() => setPwdSheet(false)}>
          <form className="stack" onSubmit={changePassword}>
            <Field
              label="Current password"
              type="password"
              required
              value={curPassword}
              onChange={(e) => setCurPassword(e.target.value)}
            />
            <Field
              label="New password"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <Button type="submit" busy={busy} className="button-block">
              Update password
            </Button>
          </form>
        </Sheet>
      )}
      {emailSheet && (
        <Sheet title="Add recovery email" onClose={() => setEmailSheet(false)}>
          <form className="stack" onSubmit={sendEmailVerification}>
            <Field
              label="Email address"
              type="email"
              required
              value={recoveryEmail}
              onChange={(e) => setRecoveryEmail(e.target.value)}
            />
            <Field
              label="Current password"
              type="password"
              required
              value={emailPassword}
              onChange={(e) => setEmailPassword(e.target.value)}
            />
            <Button type="submit" busy={busy} className="button-block">
              Send verification link
            </Button>
          </form>
        </Sheet>
      )}
      {confirm && (
        <Sheet
          title="Delete your account?"
          onClose={() => setConfirm(false)}
          footer={
            <Button
              variant="danger"
              className="button-block"
              busy={busy}
              disabled={!deletePassword}
              onClick={() => leave(true)}
            >
              Delete account
            </Button>
          }
        >
          <div className="stack">
            <p>This anonymizes your account and permanently removes your personal details.</p>
            <Field
              label="Current password"
              type="password"
              required
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
            />
          </div>
        </Sheet>
      )}
    </div>
  );
}
