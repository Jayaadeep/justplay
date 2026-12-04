import { Component, lazy, Suspense, useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { WifiOff } from 'lucide-react';
import { api } from '@/api/apiClient';
import { BottomTabBar } from '@/components/layout/BottomTabBar';
import { Navbar } from '@/components/layout/Navbar';
import { ErrorState, PageSkeleton, ToastRegion } from '@/components/ui';
import { useOnline } from '@/hooks/useOnline';
import { liveSocket, refreshSocketAuth } from '@/api/realtimeClient';
import { useAuth } from '@/stores/authStore';
import { usePrefs } from '@/stores/preferencesStore';
import { useUI } from '@/stores/uiStore';

const Auth = lazy(() => import('@/pages/AuthPage'));
const Welcome = lazy(() => import('@/pages/WelcomePage'));
const Profile = lazy(() => import('@/pages/ProfilePage'));
const MatchDetailsPage = lazy(() => import('@/pages/MatchDetailsPage'));
const Matches = lazy(() => import('@/pages/MatchesPage'));
const Moments = lazy(() => import('@/pages/MomentsPage'));
const Notifications = lazy(() => import('@/pages/NotificationsPage'));
const SearchPage = lazy(() => import('@/pages/SearchPage'));
const Teams = lazy(() => import('@/pages/TeamsPage'));
const Tournaments = lazy(() => import('@/pages/TournamentsPage'));
const Leaderboards = lazy(() => import('@/pages/LeaderboardsPage'));
const Score = lazy(() => import('@/pages/ScoringPage'));
const MatchWizard = lazy(() => import('@/pages/NewMatchPage'));
const JoinMatchPage = lazy(() => import('@/pages/JoinMatchPage'));
const Admin = lazy(() => import('@/pages/AdminPage'));
const Home = lazy(() => import('@/pages/HomePage'));

function Layout() {
  const location = useLocation();
  const online = useOnline();
  const bootError = useAuth((state) => state.bootError);
  const boot = useAuth((state) => state.boot);
  const reel = /^\/(moments\/?$|moment\/)/.test(location.pathname);
  const focused = /^\/score(\/|$)/.test(location.pathname);
  return (
    <div className={'app-shell ' + (reel ? 'app-reel ' : '') + (focused ? 'app-focused' : '')}>
      {!focused && <Navbar />}
      {!online && (
        <div className="offline-banner" role="status">
          <WifiOff size={15} /> You’re offline. Scoring is saved on your phone.
        </div>
      )}
      {online && bootError && (
        <div className="offline-banner" role="status">
          <span>Couldn’t verify your session.</span>
          <button type="button" className="jp-inline-link" onClick={boot}>
            Retry
          </button>
        </div>
      )}
      <main
        id="main-content"
        tabIndex={-1}
        key={location.pathname}
        className={'app-main' + (reel || focused ? '' : ' jp-main-enter')}
      >
        <Outlet />
      </main>
      {!focused && <BottomTabBar />}
    </div>
  );
}

export function RequireUser({ children }) {
  const user = useAuth((state) => state.user);
  const ready = useAuth((state) => state.ready);
  const location = useLocation();
  if (!ready) return <PageSkeleton />;
  if (!user)
    return (
      <Navigate
        to={'/login?next=' + encodeURIComponent(location.pathname + location.search)}
        replace
      />
    );
  return children || <Outlet />;
}

class AppBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error)
      return (
        <div className="page">
          <ErrorState error={this.state.error} retry={() => window.location.reload()} />
        </div>
      );
    return this.props.children;
  }
}

export default function App() {
  const location = useLocation();
  const theme = usePrefs((state) => state.theme);
  const boot = useAuth((state) => state.boot);
  useEffect(() => {
    boot();
  }, [boot]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const mode = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
      document.documentElement.dataset.theme = mode;
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', mode === 'dark' ? '#0a0a0a' : '#ffffff');
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const welcome = usePrefs((state) => state.onboardingDone);
  const ready = useAuth((state) => state.ready);
  const user = useAuth((state) => state.user);
  const setUnread = useUI((state) => state.setUnread);
  const setLiveCount = useUI((state) => state.setLiveCount);
  useEffect(() => {
    api('/matches/counts')
      .then((data) => setLiveCount(data.live || 0))
      .catch(() => {});
  }, [setLiveCount]);
  useEffect(() => {
    if (!user) {
      setUnread(0);
      return;
    }
    api('/notifications?limit=1')
      .then((data) => setUnread(data.unreadCount || 0))
      .catch(() => {});
    let active = true;
    const socket = liveSocket();
    socket.on('notification:new', () => setUnread(useUI.getState().unread + 1));
    const reconnectWithRefresh = () => {
      refreshSocketAuth().then((ok) => {
        if (ok && active && !socket.connected) socket.connect();
      });
    };
    socket.on('auth:expired', reconnectWithRefresh);
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect' && useAuth.getState().user) reconnectWithRefresh();
    });
    return () => {
      active = false;
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [user, setUnread]);
  return (
    <AppBoundary>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <Suspense fallback={<PageSkeleton />}>
        <Routes>
          <Route path="/welcome" element={<Welcome />} />
          <Route path="/login" element={<Auth mode="login" />} />
          <Route path="/register" element={<Auth mode="register" />} />
          <Route path="/forgot-password" element={<Auth mode="forgot" />} />
          <Route path="/reset-password" element={<Auth mode="reset" />} />
          <Route path="/verify-email" element={<Auth mode="verify" />} />
          <Route
            path="/profile/setup"
            element={
              <RequireUser>
                <Profile mode="setup" />
              </RequireUser>
            }
          />
          <Route element={<Layout />}>
            <Route
              index
              element={ready && !welcome && !user ? <Navigate to="/welcome" replace /> : <Home />}
            />
            <Route path="/matches" element={<Matches />} />
            <Route path="/match/:id" element={<MatchDetailsPage />} />
            <Route path="/moments" element={<Moments mode="feed" />} />
            <Route path="/moment/:id" element={<Moments mode="single" />} />
            <Route
              path="/moments/upload"
              element={
                <RequireUser>
                  <Moments mode="upload" />
                </RequireUser>
              }
            />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/teams" element={<Teams />} />
            <Route
              path="/teams/mine"
              element={
                <RequireUser>
                  <Teams defaultMine />
                </RequireUser>
              }
            />
            <Route path="/team/:id" element={<Teams />} />
            <Route path="/join/:code" element={<JoinMatchPage />} />
            <Route path="/tournaments" element={<Tournaments />} />
            <Route path="/tournament/:id" element={<Tournaments />} />
            <Route path="/leaderboards" element={<Leaderboards />} />
            <Route
              path="/score"
              element={
                <RequireUser>
                  <MatchWizard />
                </RequireUser>
              }
            />
            <Route
              path="/score/:id"
              element={
                <RequireUser>
                  <Score />
                </RequireUser>
              }
            />
            <Route path="/profile" element={<Profile />} />
            <Route path="/player/:id" element={<Profile />} />
            <Route
              path="/profile/edit"
              element={
                <RequireUser>
                  <Profile mode="edit" />
                </RequireUser>
              }
            />
            <Route path="/settings" element={<Profile mode="settings" />} />
            <Route
              path="/admin"
              element={
                <RequireUser>
                  <Admin />
                </RequireUser>
              }
            />
            <Route
              path="*"
              element={
                <div className="page">
                  <ErrorState error={new Error('This page may have moved.')} />
                </div>
              }
            />
          </Route>
        </Routes>
      </Suspense>
      <ToastRegion />
    </AppBoundary>
  );
}
