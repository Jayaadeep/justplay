import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ChevronRight,
  Clock,
  PlayCircle,
  Radio,
  Search as SearchIcon,
  Trophy,
  UsersRound,
  X,
} from 'lucide-react';
import { MatchCards, TeamMark } from '@/components/matches/MatchCard';
import {
  Avatar,
  Chip,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  PageHeading,
  PageSkeleton,
  SectionHeading,
  Tabs,
} from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { useResource } from '@/hooks/useResource';
import { usePrefs } from '@/stores/preferencesStore';
import './SearchPage.css';

const tabs = ['Matches', 'Players', 'Teams', 'Tournaments'];

const discoveryLinks = [
  { to: '/matches', title: 'Live matches', detail: 'Active local scoreboards', Icon: Radio },
  { to: '/leaderboards', title: 'Top performers', detail: 'Runs, wickets & sixes', Icon: Trophy },
  { to: '/teams', title: 'Local teams', detail: 'Clubs & squad rosters', Icon: UsersRound },
  { to: '/moments', title: 'Watch Moments', detail: 'Best match replays', Icon: PlayCircle },
];

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const initialTab = tabs.includes(params.get('tab')) ? params.get('tab') : 'Matches';
  const [tab, setTab] = useState(initialTab);
  const [query, setQuery] = useState(params.get('q') || '');
  const value = useDebounce(query.trim());
  const history = usePrefs((state) => state.searchHistory);
  const remember = usePrefs((state) => state.rememberSearch);
  const forget = usePrefs((state) => state.forgetSearch);

  const endpoint = value
    ? {
        Matches: '/matches?limit=20&q=' + encodeURIComponent(value),
        Players: '/users/search?limit=20&q=' + encodeURIComponent(value),
        Teams: '/teams?limit=20&q=' + encodeURIComponent(value),
        Tournaments: '/tournaments?limit=20&q=' + encodeURIComponent(value),
      }[tab]
    : null;
  const resource = useResource(endpoint, []);

  function switchTab(next) {
    setTab(next);
    const updated = new URLSearchParams(params);
    updated.set('tab', next);
    setParams(updated, { replace: true });
  }

  function submit(event) {
    event.preventDefault();
    if (query.trim()) remember(query.trim());
  }

  return (
    <div className="page page-narrow stack">
      <PageHeading title="Search" back="/" />
      <form onSubmit={submit}>
        <Field
          label={'Search ' + tab.toLowerCase()}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          end={<SearchIcon size={19} />}
        />
      </form>
      <Tabs items={tabs} value={tab} onChange={switchTab} />
      {!value ? (
        <div className="stack-lg">
          {history.length > 0 && (
            <section className="stack-sm">
              <p className="caption">Recent searches</p>
              <div className="inline wrap">
                {history.map((item) => (
                  <span className="inline" key={item}>
                    <Chip onClick={() => setQuery(item)}>
                      <Clock size={13} /> {item}
                    </Chip>
                    <IconButton label={'Remove ' + item} onClick={() => forget(item)}>
                      <X size={15} />
                    </IconButton>
                  </span>
                ))}
              </div>
            </section>
          )}
          <section className="stack-sm">
            <SectionHeading title="Explore local cricket" icon={Trophy} />
            <div className="discover-grid">
              {discoveryLinks.map(({ to, title, detail, Icon }) => (
                <Link key={to} to={to} className="card panel card-link discover-card">
                  <span className="empty-art">
                    <Icon size={22} />
                  </span>
                  <span className="list-row-text">
                    <strong>{title}</strong>
                    <small>{detail}</small>
                  </span>
                  <ChevronRight size={17} className="muted" />
                </Link>
              ))}
            </div>
          </section>
        </div>
      ) : resource.pending ? (
        <PageSkeleton />
      ) : resource.error ? (
        <ErrorState error={resource.error} retry={resource.reload} />
      ) : !resource.data.length ? (
        <EmptyState icon={SearchIcon} title={'No ' + tab.toLowerCase() + ' found'} />
      ) : tab === 'Matches' ? (
        <MatchCards matches={resource.data} />
      ) : (
        <div className="card panel">
          {tab === 'Players' &&
            resource.data.map((person) => (
              <Link
                key={person._id}
                className="list-row"
                to={'/player/' + person.username}
                onClick={() => remember(value)}
              >
                <Avatar person={person} />
                <span className="list-row-text">
                  <strong>{person.name}</strong>
                  <small>
                    @{person.username}
                    {person.city ? ' · ' + person.city : ''}
                  </small>
                </span>
                <ChevronRight size={18} />
              </Link>
            ))}
          {tab === 'Teams' &&
            resource.data.map((team) => (
              <Link
                key={team._id}
                className="list-row"
                to={'/team/' + team._id}
                onClick={() => remember(value)}
              >
                <TeamMark team={team} />
                <span className="list-row-text">
                  <strong>{team.name}</strong>
                  <small>
                    {team.city} · {team.rosterSize} players
                  </small>
                </span>
                <UsersRound size={17} />
              </Link>
            ))}
          {tab === 'Tournaments' &&
            resource.data.map((tournament) => (
              <Link
                key={tournament._id}
                className="list-row"
                to={'/tournament/' + tournament._id}
                onClick={() => remember(value)}
              >
                <span className="quick-action-icon">
                  <Trophy size={19} />
                </span>
                <span className="list-row-text">
                  <strong>{tournament.name}</strong>
                  <small>
                    {tournament.format} · {tournament.teams.length} teams
                  </small>
                </span>
                <ChevronRight size={18} />
              </Link>
            ))}
        </div>
      )}
    </div>
  );
}
