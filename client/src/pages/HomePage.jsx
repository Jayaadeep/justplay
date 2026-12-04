import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { GreetingBanner } from '@/components/home/GreetingBanner';
import { LiveTicker } from '@/components/layout/LiveTicker';
import { ActionPanel } from '@/components/home/ActionPanel';
import { FeaturedMatchCard } from '@/components/home/FeaturedMatchCard';
import { MatchCenter } from '@/components/home/MatchCenter';
import { JoinMatchSheet } from '@/components/matches/JoinMatchSheet';
import { ClaimStatsCard } from '@/components/home/ClaimStatsCard';
import { PendingRequestsCard } from '@/components/home/PendingRequestsCard';
import { TopPerformersCard } from '@/components/home/TopPerformersCard';
import { TournamentsNearbyCard } from '@/components/home/TournamentsNearbyCard';
import { YourStatsCard } from '@/components/home/YourStatsCard';
import { Brand } from '@/components/ui';
import { useResource } from '@/hooks/useResource';
import { mergeMatchPatch, useMatchStream } from '@/api/realtimeClient';
import { useAuth } from '@/stores/authStore';
import { useUI } from '@/stores/uiStore';
import './HomePage.css';

export default function HomePage() {
  const user = useAuth((state) => state.user);
  const setLiveCount = useUI((state) => state.setLiveCount);

  const [centerTab, setCenterTab] = useState('live');
  const [scope, setScope] = useState('all');
  const [metric, setMetric] = useState('runs');
  const [period, setPeriod] = useState('week');
  const [leaderScope, setLeaderScope] = useState('all');
  const [statsRange, setStatsRange] = useState('season');
  const [joinCode, setJoinCode] = useState('');

  const [livePatch, setLivePatch] = useState(null);
  const [flash, setFlash] = useState(false);
  const lastScoreKey = useRef('');

  const home = useResource('/home');
  const featuredId = home.data?.featured?.id || null;
  const featuredMode = home.data?.featured?.mode || 'live';
  const featuredDetail = useResource(featuredId ? '/matches/' + featuredId : null);

  const mcParams = new URLSearchParams({ status: centerTab, limit: 6, filter: scope });
  const matchCenter = useResource('/matches?' + mcParams, []);

  const lbParams = new URLSearchParams({
    stat: metric,
    period,
    scope: leaderScope,
    autoFallback: 'true',
    limit: 5,
  });
  if (leaderScope === 'near' && user?.city) lbParams.set('city', user.city);
  const leaderboard = useResource('/leaderboard?' + lbParams);

  const tournaments = useResource('/tournaments?near=1&limit=3', []);
  const myStats = useResource(user ? '/stats/me?range=' + statsRange : null);
  const pendingReqs = useResource(user ? '/requests' : null, []);
  const claimSuggestions = useResource(user ? '/claims/suggestions' : null, []);

  useEffect(() => {
    if (home.data?.counts) setLiveCount(home.data.counts.live || 0);
  }, [home.data, setLiveCount]);

  const reloadLive = useCallback(() => {
    home.reload();
    if (centerTab === 'live') matchCenter.reload();
    if (user) pendingReqs.reload();
  }, [home, centerTab, matchCenter, user, pendingReqs]);

  useEffect(() => {
    const timer = setInterval(reloadLive, 10000);
    return () => clearInterval(timer);
  }, [reloadLive]);

  const reloadFeatured = featuredDetail.reload;
  useMatchStream(
    featuredMode === 'live' ? featuredId : null,
    undefined,
    (patch) => {
      setLivePatch((current) => {
        if (!current || patch.matchId !== current.matchId) {
          const baseState =
            featuredDetail.data?._id === patch.matchId ? featuredDetail.data.state : null;
          return {
            matchId: patch.matchId,
            revision: patch.revision,
            state: mergeMatchPatch(baseState, patch),
            updatedAt: patch.updatedAt,
          };
        }
        if (patch.revision <= current.revision) return current;
        return {
          matchId: patch.matchId,
          revision: patch.revision,
          state: mergeMatchPatch(current.state, patch),
          updatedAt: patch.updatedAt || current.updatedAt,
        };
      });
    },
    reloadFeatured,
  );

  useEffect(() => {
    setLivePatch(null);
  }, [featuredId]);

  const mergedFeatured = useMemo(() => {
    const base = featuredDetail.data;
    if (!base) return null;
    if (livePatch && livePatch.matchId === base._id && livePatch.revision > (base.revision ?? -1)) {
      return { ...base, state: livePatch.state, revision: livePatch.revision };
    }
    return base;
  }, [featuredDetail.data, livePatch]);

  const activeScoreSig = useMemo(() => {
    const inn = mergedFeatured?.state?.innings?.at(-1) || mergedFeatured?.innings?.at(-1);
    return inn ? `${mergedFeatured?._id}:${inn.runs}/${inn.wickets}:${inn.legalBalls}` : '';
  }, [mergedFeatured]);

  useEffect(() => {
    if (!activeScoreSig) return;
    if (lastScoreKey.current && lastScoreKey.current !== activeScoreSig) {
      setFlash(true);
      const t = setTimeout(() => setFlash(false), 700);
      lastScoreKey.current = activeScoreSig;
      return () => clearTimeout(t);
    }
    lastScoreKey.current = activeScoreSig;
  }, [activeScoreSig]);

  const counts = home.data?.counts;
  const liveCount = counts?.live ?? 0;
  const nearMeCount = counts?.nearMeLive ?? 0;
  const tickerMatches = home.data?.liveTicker || [];
  const featuredLoading =
    (home.pending && !home.data) ||
    (Boolean(featuredId) && featuredDetail.pending && !featuredDetail.data);

  return (
    <div className="jp-home-wrap">
      <LiveTicker matches={tickerMatches} />

      <div className="jp-home-page">
        <section className="jp-greeting-band" aria-label="Welcome summary">
          <GreetingBanner
            user={user}
            attention={home.data?.attention}
            liveCount={liveCount}
            nearMeCount={nearMeCount}
          />
        </section>

        <section className="jp-hero-row" aria-label="Featured match and quick actions">
          <FeaturedMatchCard
            match={featuredId ? { _id: featuredId } : null}
            detail={mergedFeatured}
            mode={featuredMode}
            loading={featuredLoading}
            error={home.error || featuredDetail.error}
            onRetry={() => {
              home.reload();
              featuredDetail.reload();
            }}
            flash={flash}
            onBrowseResults={() => setCenterTab('completed')}
          />
          <ActionPanel onJoinCode={(code) => setJoinCode(code)} />
        </section>

        <section className="jp-main-grid">
          <div className="jp-main-left">
            <MatchCenter
              tab={centerTab}
              onTab={setCenterTab}
              scope={scope}
              onScope={setScope}
              counts={counts}
              matches={matchCenter.data}
              loading={matchCenter.pending && !matchCenter.data.length}
              error={matchCenter.error}
              onRetry={matchCenter.reload}
              hasCity={Boolean(user?.city)}
            />
          </div>

          <aside className="jp-main-right" aria-label="Activity, leaderboards and stats">
            {user && (
              <>
                <ClaimStatsCard
                  items={claimSuggestions.data || []}
                  loading={claimSuggestions.pending && !claimSuggestions.data.length}
                  error={claimSuggestions.error}
                  onRetry={claimSuggestions.reload}
                  onChanged={() => {
                    claimSuggestions.reload();
                    pendingReqs.reload();
                    home.reload();
                  }}
                />
                <PendingRequestsCard
                  items={pendingReqs.data || []}
                  loading={pendingReqs.pending && !pendingReqs.data.length}
                  error={pendingReqs.error}
                  onRetry={pendingReqs.reload}
                  onChanged={() => {
                    pendingReqs.reload();
                    home.reload();
                    leaderboard.reload();
                    myStats.reload();
                  }}
                />
              </>
            )}

            <TopPerformersCard
              metric={metric}
              onMetric={setMetric}
              period={period}
              actualPeriod={leaderboard.data?.actualPeriod}
              onPeriod={setPeriod}
              scope={leaderScope}
              onScope={setLeaderScope}
              city={user?.city}
              items={leaderboard.data?.items || []}
              me={leaderboard.data?.me}
              user={user}
              loading={leaderboard.pending && !leaderboard.data}
              error={leaderboard.error}
              onRetry={leaderboard.reload}
            />

            <YourStatsCard
              stats={myStats.data}
              range={statsRange}
              onRange={setStatsRange}
              user={user}
              loading={Boolean(user) && myStats.pending && !myStats.data}
              error={myStats.error}
              onRetry={myStats.reload}
            />

            <TournamentsNearbyCard
              items={tournaments.data}
              user={user}
              loading={tournaments.pending && !tournaments.data.length}
              error={tournaments.error}
              onRetry={tournaments.reload}
              onRegistered={() => tournaments.reload()}
            />
          </aside>
        </section>

        <footer className="jp-footer">
          <div className="jp-footer-left">
            <Brand />
            <span>Every match counts.</span>
          </div>
          <nav className="jp-footer-links" aria-label="Footer">
            <Link to="/welcome">About</Link>
            <Link to="/settings">Get the app</Link>
            <Link to="/settings">Privacy</Link>
            <Link to="/settings">Terms</Link>
            <Link to="/settings">Contact</Link>
          </nav>
        </footer>
      </div>

      {joinCode && (
        <JoinMatchSheet
          code={joinCode}
          onClose={() => setJoinCode('')}
          onJoined={() => {
            home.reload();
            matchCenter.reload();
            claimSuggestions.reload();
            pendingReqs.reload();
          }}
        />
      )}
    </div>
  );
}
