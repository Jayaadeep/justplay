import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapPin, Plus, Search, Trophy, UsersRound } from 'lucide-react';
import { MatchCards } from '@/components/matches/MatchCard';
import {
  Button,
  Chip,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  PageHeading,
  Skeleton,
  Tabs,
} from '@/components/ui';
import { useResource } from '@/hooks/useResource';
import { useAuth } from '@/stores/authStore';
import './MatchesPage.css';

const segments = [
  ['live', 'Live'],
  ['upcoming', 'Upcoming'],
  ['completed', 'Completed'],
];
const filters = [
  ['all', 'All'],
  ['near', 'Near me'],
  ['mine', 'My matches'],
  ['teams', 'My teams'],
  ['tournament', 'Tournament'],
];
export default function MatchesPage() {
  const user = useAuth((state) => state.user);
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('status') || params.get('tab');
  const segment = segments.find(([value]) => value === rawTab)?.[0] || 'live';
  const rawFilter = (params.get('filter') || 'all').toLowerCase();
  const filter =
    filters.find(([k, label]) => k === rawFilter || label.toLowerCase() === rawFilter)?.[0] ||
    'all';
  const [city, setCity] = useState(() => params.get('city') ?? user?.city ?? '');
  const limit = Number(params.get('limit')) || 12;
  const query = new URLSearchParams({
    status: segment,
    limit: Math.min(limit, 50),
  });
  if (filter === 'teams') query.set('mine', 'teams');
  else if (filter === 'tournament') query.set('tournament', 'true');
  else query.set('filter', filter);
  if (filter === 'near' && city.trim()) query.set('city', city.trim());
  const matches = useResource('/matches?' + query, []);
  function set(key, value) {
    const next = new URLSearchParams(params);
    if (key === 'tab') next.delete('status');
    next.set(key, value);
    if (key !== 'limit') next.delete('limit');
    setParams(next);
  }
  return (
    <div className="page stack">
      <PageHeading
        title="Matches"
        aside={
          <div className="inline">
            <Button to="/teams" variant="ghost" className="desktop-only">
              <UsersRound size={18} /> Teams
            </Button>
            <IconButton label="Search" to="/search?tab=Matches">
              <Search />
            </IconButton>
          </div>
        }
      />
      <div className="match-filters">
        <Tabs items={segments} value={segment} onChange={(value) => set('tab', value)} />
        <div className="chip-scroll">
          {filters.map(([key, label]) => (
            <Chip key={key} selected={key === filter} onClick={() => set('filter', key)}>
              {label}
            </Chip>
          ))}
        </div>
        {filter === 'near' && (
          <Field
            label="City"
            type="search"
            value={city}
            onChange={(event) => setCity(event.target.value)}
            end={<MapPin size={19} />}
          />
        )}
      </div>
      {matches.pending && !matches.data.length ? (
        <div className="matches-grid">
          <Skeleton className="skeleton-hero" />
          <Skeleton className="skeleton-hero" />
        </div>
      ) : matches.error ? (
        <ErrorState error={matches.error} retry={matches.reload} />
      ) : matches.data.length ? (
        <>
          <MatchCards matches={matches.data} />
          {matches.data.length === limit && limit < 50 && (
            <Button variant="secondary" onClick={() => set('limit', limit + 12)}>
              Load more matches
            </Button>
          )}
        </>
      ) : (
        <EmptyState
          icon={Trophy}
          title={
            (filter === 'teams' || filter === 'mine') && !user
              ? 'Find your matches'
              : 'No ' + segment + ' matches here'
          }
          action={filter === 'My teams' && !user ? 'Sign in' : 'Score a match'}
          to={filter === 'My teams' && !user ? '/login?next=/matches' : '/score'}
        />
      )}
      <div className="small-screen-links">
        <Link to="/teams">
          <UsersRound size={16} /> Teams
        </Link>
        <Link to="/tournaments">
          <Trophy size={16} /> Tournaments
        </Link>
      </div>
      <Button className="floating-new-match" to="/score">
        <Plus size={20} /> New match
      </Button>
    </div>
  );
}
