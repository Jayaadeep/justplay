import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, Medal, Trophy } from 'lucide-react';
import {
  Avatar,
  Button,
  Chip,
  EmptyState,
  ErrorState,
  Field,
  PageHeading,
  PageSkeleton,
} from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { useResource } from '@/hooks/useResource';
import { useAuth } from '@/stores/authStore';
import './LeaderboardsPage.css';

const metrics = [
  ['runs', 'Runs'],
  ['wickets', 'Wickets'],
  ['sixes', 'Sixes'],
];

export default function LeaderboardsPage() {
  const [params, setParams] = useSearchParams();
  const city = useAuth((state) => state.user?.city);
  return (
    <div className="page page-narrow stack">
      <PageHeading title="Leaderboard" back="/" />
      <Leaderboard
        initialCity={params.get('city') || ''}
        period={
          ['week', 'month', 'all'].includes(params.get('period')) ? params.get('period') : 'all'
        }
        onPeriod={(period) => {
          const next = new URLSearchParams(params);
          next.set('period', period);
          setParams(next, { replace: true });
        }}
        localCity={city}
      />
    </div>
  );
}

export function Leaderboard({
  tournamentId,
  initialCity = '',
  period = 'all',
  onPeriod,
  localCity,
}) {
  const [metric, setMetric] = useState('runs');
  const [city, setCity] = useState(initialCity);
  const [page, setPage] = useState(0);
  const homeCity = useDebounce(city.trim());
  const path = tournamentId ? '/tournaments/' + tournamentId + '/leaderboard' : '/leaderboard';
  const query = new URLSearchParams({
    stat: metric,
    period,
    autoFallback: 'false',
    limit: 18,
    skip: page * 18,
  });
  if (homeCity) query.set('city', homeCity);
  const resource = useResource(path + '?' + query);
  const items = resource.data?.items || [];
  const podium = [items[1], items[0], items[2]];
  const label = metrics.find(([key]) => key === metric)[1];
  return (
    <div className="stack">
      <div className="chip-scroll">
        {metrics.map(([key, name]) => (
          <Chip
            key={key}
            selected={key === metric}
            onClick={() => {
              setMetric(key);
              setPage(0);
            }}
          >
            {name}
          </Chip>
        ))}
      </div>
      {!tournamentId && (
        <div className="leader-filters">
          <Field
            label="Filter by city"
            value={city}
            onChange={(event) => {
              setCity(event.target.value);
              setPage(0);
            }}
          />
          {localCity && localCity !== city && (
            <Button variant="ghost" onClick={() => setCity(localCity)}>
              My city
            </Button>
          )}
          {onPeriod && (
            <div className="inline">
              <Chip
                selected={period === 'all'}
                onClick={() => {
                  onPeriod('all');
                  setPage(0);
                }}
              >
                All time
              </Chip>
              <Chip
                selected={period === 'month'}
                onClick={() => {
                  onPeriod('month');
                  setPage(0);
                }}
              >
                This month
              </Chip>
              <Chip
                selected={period === 'week'}
                onClick={() => {
                  onPeriod('week');
                  setPage(0);
                }}
              >
                This week
              </Chip>
            </div>
          )}
        </div>
      )}
      {resource.pending ? (
        <PageSkeleton />
      ) : resource.error ? (
        <ErrorState error={resource.error} retry={resource.reload} />
      ) : !items.length ? (
        <EmptyState icon={Trophy} title="No players on this leaderboard yet" />
      ) : (
        <>
          {page === 0 && (
            <div className="leader-podium card">
              {podium.map((row, index) => {
                const slotNames = ['podium-2nd', 'podium-1st', 'podium-3rd'];
                if (!row) return <div key={slotNames[index]} />;
                const key = row._id || row.user?._id || slotNames[index];
                const cls = 'leader-podium-player rank-' + [2, 1, 3][index];
                const body = (
                  <>
                    {index === 1 && <Trophy size={22} className="text-green" />}
                    <Avatar person={row.user} size={index === 1 ? 60 : 44} ring={index === 1} />
                    <strong>
                      {row.user?.name}{' '}
                      {row.isGuest ? <span className="jp-guest-tag">Guest</span> : null}
                    </strong>
                    <small>
                      {row.value} {label.toLowerCase()}
                    </small>
                    <span className="podium-base">{[2, 1, 3][index]}</span>
                  </>
                );
                return row.isGuest || !row.user?.username ? (
                  <div key={key} className={cls}>
                    {body}
                  </div>
                ) : (
                  <Link key={key} className={cls} to={'/player/' + row.user.username}>
                    {body}
                  </Link>
                );
              })}
            </div>
          )}
          {items.length > (page === 0 ? 3 : 0) && (
            <div className="card panel">
              {items.slice(page === 0 ? 3 : 0).map((row, index) => {
                const key = row._id || row.user?._id || `row-${index}`;
                const inner = (
                  <>
                    <span className="leader-rank">{index + (page === 0 ? 4 : page * 18 + 1)}</span>
                    <Avatar person={row.user} size={37} />
                    <span className="list-row-text">
                      <strong>
                        {row.user?.name}{' '}
                        {row.isGuest ? <span className="jp-guest-tag">Guest</span> : null}
                      </strong>
                      <small>
                        {row.teamShortName ? `${row.teamShortName} · ` : ''}
                        {row.user?.city ||
                          (row.user?.username ? '@' + row.user.username : 'Unclaimed player')}
                      </small>
                    </span>
                    <strong className="text-green num">{row.value}</strong>
                    {!row.isGuest && row.user?.username ? <ChevronRight size={17} /> : null}
                  </>
                );
                return row.isGuest || !row.user?.username ? (
                  <div className="list-row" key={key}>
                    {inner}
                  </div>
                ) : (
                  <Link className="list-row" key={key} to={'/player/' + row.user.username}>
                    {inner}
                  </Link>
                );
              })}
            </div>
          )}
          {(page > 0 || resource.data.hasMore) && (
            <div className="spread">
              <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Medal className="text-green" size={18} />
              <Button
                variant="secondary"
                disabled={!resource.data.hasMore}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
