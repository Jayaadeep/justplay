import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  Check,
  House,
  LogOut,
  PlayCircle,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  Trophy,
  UserRound,
  Users,
} from 'lucide-react';
import { api, matchPath } from '../../api';
import { useDebounce } from '../../hooks';
import { notifyError, useAuth, useUI } from '../../store';
import { formatDate } from '../MatchCard';
import { Avatar, Brand, IconButton } from '../ui';
import './Nav.css';

const mobileNavigation = [
  ['/', 'Home', House],
  ['/matches', 'Matches', Trophy],
  ['/score', 'Score', Plus],
  ['/moments', 'Moments', PlayCircle],
  ['/profile', 'Profile', UserRound],
];

function notificationText(item) {
  if (item.message) return item.message;
  const actor = item.actorId?.name || 'Someone';
  if (item.type === 'follow') return `${actor} started following you`;
  if (item.type === 'like') return `${actor} liked your Moment`;
  if (item.type === 'comment') return `${actor} commented on your Moment`;
  return `${actor} updated a match`;
}

function notificationTarget(item) {
  if (item.link) return item.link;
  if (item.momentId) return '/moments?clip=' + item.momentId;
  if (item.matchId) return '/match/' + item.matchId;
  if (item.tournamentId) return '/tournament/' + item.tournamentId;
  return '/notifications';
}

export function TopNav() {
  const user = useAuth((state) => state.user);
  const logout = useAuth((state) => state.logout);
  const unread = useUI((state) => state.unread);
  const setUnread = useUI((state) => state.setUnread);
  const liveCount = useUI((state) => state.liveCount);

  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);

  const [bellOpen, setBellOpen] = useState(false);
  const [notes, setNotes] = useState([]);
  const [notesLoading, setNotesLoading] = useState(false);

  const [menuOpen, setMenuOpen] = useState(false);

  const debounced = useDebounce(query.trim(), 250);
  const inputRef = useRef(null);
  const searchRef = useRef(null);
  const bellRef = useRef(null);
  const menuRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
      } else if (event.key === 'Escape') {
        setSearchOpen(false);
        setBellOpen(false);
        setMenuOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onOutside = (event) => {
      if (searchRef.current && !searchRef.current.contains(event.target)) setSearchOpen(false);
      if (bellRef.current && !bellRef.current.contains(event.target)) setBellOpen(false);
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    if (debounced.length < 2) {
      setResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    api('/search?q=' + encodeURIComponent(debounced))
      .then((data) => {
        if (!cancelled) {
          setResults(data);
          setSearching(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResults({ codeMatch: null, teams: [], players: [], tournaments: [] });
          setSearching(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  function openBell() {
    const next = !bellOpen;
    setBellOpen(next);
    setMenuOpen(false);
    if (next && user) {
      setNotesLoading(true);
      api('/notifications?limit=20')
        .then((data) => {
          setNotes(data.items || []);
          setUnread(data.unreadCount || 0);
        })
        .catch(() => {})
        .finally(() => setNotesLoading(false));
    }
  }

  async function markAllRead() {
    try {
      const data = await api('/notifications/read', { method: 'POST', body: {} });
      setUnread(data.unreadCount || 0);
      setNotes((current) => current.map((n) => ({ ...n, read: true })));
    } catch (err) {
      notifyError(err);
    }
  }

  async function openNotification(item) {
    setBellOpen(false);
    if (!item.read) {
      api('/notifications/read', { method: 'POST', body: { id: item._id } })
        .then((d) => setUnread(d.unreadCount || 0))
        .catch(() => {});
      setNotes((cur) => cur.map((n) => (n._id === item._id ? { ...n, read: true } : n)));
    }
    navigate(notificationTarget(item));
  }

  function onSubmitSearch(event) {
    event.preventDefault();
    if (debounced.length < 2) return;
    setSearchOpen(false);
    if (results?.codeMatch) return navigate(matchPath(results.codeMatch));
    if (results?.teams?.[0]) return navigate('/team/' + results.teams[0]._id);
    if (results?.players?.[0]) return navigate('/player/' + results.players[0].username);
    if (results?.tournaments?.[0]) return navigate('/tournament/' + results.tournaments[0]._id);
    navigate('/search?q=' + encodeURIComponent(debounced));
  }

  const hasResults =
    results &&
    (results.codeMatch ||
      results.teams?.length ||
      results.players?.length ||
      results.tournaments?.length);

  return (
    <header className="jp-topnav">
      <div className="jp-topnav-inner">
        <div className="jp-topnav-left">
          <Link to="/" className="brand-link" aria-label="Just Play home">
            <Brand />
          </Link>
          <nav className="jp-nav-pills" aria-label="Main menu">
            <NavLink
              to="/"
              end
              className={({ isActive }) => 'jp-nav-pill' + (isActive ? ' active' : '')}
            >
              <span>Home</span>
            </NavLink>
            <NavLink to="/matches?status=live" className="jp-nav-pill">
              <span>Live</span>
              {liveCount > 0 && (
                <span className="jp-live-count mono" aria-label={liveCount + ' live'}>
                  {liveCount}
                </span>
              )}
            </NavLink>
            <NavLink
              to="/matches"
              className={({ isActive }) => 'jp-nav-pill' + (isActive ? ' active' : '')}
            >
              <span>Matches</span>
            </NavLink>
            <NavLink
              to="/tournaments"
              className={({ isActive }) => 'jp-nav-pill' + (isActive ? ' active' : '')}
            >
              <span>Tournaments</span>
            </NavLink>
            <NavLink
              to="/moments"
              className={({ isActive }) => 'jp-nav-pill' + (isActive ? ' active' : '')}
            >
              <span>Moments</span>
            </NavLink>
            <NavLink
              to="/leaderboards"
              className={({ isActive }) => 'jp-nav-pill' + (isActive ? ' active' : '')}
            >
              <span>Leaderboards</span>
            </NavLink>
          </nav>
        </div>

        <div className="jp-topnav-right">
          <div className="jp-nav-search-wrap" ref={searchRef}>
            <form className="jp-nav-search" onSubmit={onSubmitSearch} role="search">
              <Search size={16} strokeWidth={2} className="jp-nav-search-icon" />
              <label htmlFor="topnav-search" className="sr-only">
                Search teams, players, tournaments and match codes
              </label>
              <input
                ref={inputRef}
                id="topnav-search"
                type="search"
                placeholder="Teams, players, tournaments, code"
                value={query}
                onFocus={() => setSearchOpen(true)}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setSearchOpen(true);
                }}
              />
              <kbd className="jp-kbd">⌘K</kbd>
            </form>
            {searchOpen && debounced.length >= 2 && (
              <div className="jp-search-dropdown" role="region" aria-label="Search suggestions">
                {searching ? (
                  <p className="caption" style={{ padding: 12 }}>
                    Searching…
                  </p>
                ) : !hasResults ? (
                  <p className="caption" style={{ padding: 12 }}>
                    No results for &lsquo;{debounced}&rsquo;
                  </p>
                ) : (
                  <div className="jp-search-groups">
                    {results.codeMatch && (
                      <Link
                        to={'/join/' + results.codeMatch.code}
                        className="jp-search-item"
                        onClick={() => setSearchOpen(false)}
                      >
                        <span className="jp-search-kind">CODE</span>
                        <strong>Open match {results.codeMatch.code}</strong>
                        <small>
                          {results.codeMatch.teamA?.shortName} vs{' '}
                          {results.codeMatch.teamB?.shortName}
                        </small>
                      </Link>
                    )}
                    {results.teams?.map((team) => (
                      <Link
                        key={team._id}
                        to={'/team/' + team._id}
                        className="jp-search-item"
                        onClick={() => setSearchOpen(false)}
                      >
                        <span className="jp-search-kind">TEAM</span>
                        <strong>{team.name}</strong>
                        <small>{team.city}</small>
                      </Link>
                    ))}
                    {results.players?.map((person) => (
                      <Link
                        key={person._id}
                        to={'/player/' + person.username}
                        className="jp-search-item"
                        onClick={() => setSearchOpen(false)}
                      >
                        <span className="jp-search-kind">PLAYER</span>
                        <strong>{person.name}</strong>
                        <small>@{person.username}</small>
                      </Link>
                    ))}
                    {results.tournaments?.map((t) => (
                      <Link
                        key={t._id}
                        to={'/tournament/' + t._id}
                        className="jp-search-item"
                        onClick={() => setSearchOpen(false)}
                      >
                        <span className="jp-search-kind">CUP</span>
                        <strong>{t.name}</strong>
                        <small>{t.format}</small>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <IconButton label="Search" to="/search" className="jp-mobile-search-btn">
            <Search size={20} strokeWidth={2} />
          </IconButton>

          {user ? (
            <>
              <div className="jp-popover-wrap" ref={bellRef}>
                <IconButton
                  label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
                  onClick={openBell}
                >
                  <Bell size={20} strokeWidth={2} />
                  {unread > 0 && <span className="unread-dot" />}
                </IconButton>
                {bellOpen && (
                  <div
                    className="jp-popover jp-bell-popover"
                    role="dialog"
                    aria-label="Notifications"
                  >
                    <div className="jp-popover-head">
                      <strong>Notifications</strong>
                      {unread > 0 && (
                        <button type="button" className="jp-text-link" onClick={markAllRead}>
                          <Check size={14} /> Mark all read
                        </button>
                      )}
                    </div>
                    <div className="jp-popover-body">
                      {notesLoading ? (
                        <p className="caption">Loading…</p>
                      ) : notes.length ? (
                        notes.map((item) => (
                          <button
                            key={item._id}
                            type="button"
                            className={'jp-note-row ' + (!item.read ? 'unread' : '')}
                            onClick={() => openNotification(item)}
                          >
                            <Avatar person={item.actorId} size={32} />
                            <span className="jp-note-copy">
                              <strong>{notificationText(item)}</strong>
                              <small>{formatDate(item.createdAt)}</small>
                            </span>
                            {!item.read && <span className="jp-note-dot" />}
                          </button>
                        ))
                      ) : (
                        <p className="caption">No notifications yet.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="jp-popover-wrap" ref={menuRef}>
                <button
                  type="button"
                  className="jp-nav-avatar-link"
                  aria-label="Account menu"
                  aria-expanded={menuOpen}
                  onClick={() => {
                    setMenuOpen((v) => !v);
                    setBellOpen(false);
                  }}
                >
                  <Avatar person={user} size={34} ring />
                </button>
                {menuOpen && (
                  <div className="jp-popover jp-account-popover" role="menu">
                    <Link to="/profile" onClick={() => setMenuOpen(false)}>
                      <UserRound size={16} /> My profile
                    </Link>
                    <Link to="/matches?filter=mine" onClick={() => setMenuOpen(false)}>
                      <Trophy size={16} /> My matches
                    </Link>
                    <Link to="/teams/mine" onClick={() => setMenuOpen(false)}>
                      <Users size={16} /> My teams
                    </Link>
                    <Link to="/settings" onClick={() => setMenuOpen(false)}>
                      <Settings size={16} /> Settings
                    </Link>
                    {user.isAdmin && (
                      <Link to="/admin" onClick={() => setMenuOpen(false)}>
                        <ShieldAlert size={16} /> Moderation
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        setMenuOpen(false);
                        await logout();
                        navigate('/');
                      }}
                    >
                      <LogOut size={16} /> Log out
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="inline">
              <Link to="/login" className="jp-btn jp-btn-outline jp-auth-nav-btn">
                Log in
              </Link>
              <Link to="/register" className="jp-btn jp-btn-white jp-auth-nav-btn">
                Sign up
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export function BottomTabBar() {
  const upload = useUI((state) => state.upload);
  return (
    <nav className="bottom-bar" aria-label="Main navigation">
      <div className="bottom-bar-inner">
        {mobileNavigation.map(([to, title, Icon]) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={'nav-item ' + (title === 'Score' ? 'nav-score' : '')}
          >
            <span className="nav-symbol">
              <Icon size={title === 'Score' ? 26 : 20} strokeWidth={2} />
              {title === 'Profile' && upload && (
                <span className="upload-ring" style={{ '--progress': upload.progress + '%' }} />
              )}
            </span>
            <span>{title}</span>
            <i />
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
