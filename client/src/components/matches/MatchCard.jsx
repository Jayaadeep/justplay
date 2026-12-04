import { Link } from 'react-router-dom';
import { ArrowUpRight, Calendar, ChevronRight, MapPin, Play, Shield } from 'lucide-react';
import { overText } from '@just-play/cricket';
import { idOf, matchPath } from '@/api/apiClient';
import { AnimatedNumber, Chip, LiveBadge } from '@/components/ui';
import './MatchCard.css';

export const overs = (balls = 0, ballsPerOver = 6) => overText(balls, ballsPerOver);
export const matchTitle = (match) =>
  match.title || [match.teamA?.name, match.teamB?.name].filter(Boolean).join(' vs ');
export const formatDate = (
  value,
  options = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
) => new Intl.DateTimeFormat(undefined, options).format(new Date(value));

export function TeamMark({ team, alternate, size = 44 }) {
  const animal = team?.shortName || team?.name?.slice(0, 3) || '';
  return (
    <span
      className={'team-mark ' + (alternate ? 'team-mark-alt' : '')}
      style={{ '--team-size': size + 'px' }}
      aria-hidden="true"
    >
      {team?.logoUrl ? (
        <img src={team.logoUrl} alt="" loading="lazy" />
      ) : animal ? (
        <span>{animal}</span>
      ) : (
        <Shield size={20} />
      )}
    </span>
  );
}

export function resultText(match) {
  const result = match.result || match.state?.result;
  if (!result) return '';
  const winner =
    [match.teamA, match.teamB].find((team) => idOf(team) === result.winner)?.name || 'Winner';
  if (result.type === 'runs' || result.type === 'wickets')
    return (
      winner +
      ' won by ' +
      result.margin +
      ' ' +
      (result.margin === 1 ? result.type.slice(0, -1) : result.type)
    );
  if (result.type === 'super-over') return winner + ' won the super over';
  if (result.type === 'tie') return 'Match tied';
  return result.type === 'abandoned' ? 'Match abandoned' : 'No result';
}

function chaseSummary(match, current) {
  if (!current?.target) return '';
  const runsNeeded = Math.max(0, current.target - (current.runs || 0));
  const bpo = Number(current.ballsPerOver || match.ballsPerOver || 6);
  const totalBalls = (match.oversPerInnings || 0) * bpo;
  const ballsLeft = Math.max(0, totalBalls - (current.legalBalls || 0));
  const batting = [match.teamA, match.teamB].find((t) => idOf(t) === current.battingTeam);
  const label = batting?.shortName || batting?.name || 'Batting team';
  if (runsNeeded === 0) return label + ' reached target';
  return label + ' need ' + runsNeeded + ' runs in ' + ballsLeft + ' balls';
}

export function MatchCard({ match, featured = false }) {
  const live = ['live', 'innings-break'].includes(match.status);
  const upcoming = match.status === 'upcoming';
  const innings = match.innings || [];
  const current = innings.at(-1);
  const progress = current
    ? Math.min(100, (current.legalBalls / (match.oversPerInnings * 6)) * 100)
    : 0;
  const result = resultText(match);
  const chase = !result && live ? chaseSummary(match, current) : '';

  return (
    <Link
      className={'match-card card card-link ' + (featured ? 'match-card-featured' : '')}
      to={matchPath(match)}
    >
      <div className="match-card-header">
        <div className="inline">
          {live ? (
            <LiveBadge />
          ) : upcoming ? (
            <Chip>
              <Calendar size={13} /> {formatDate(match.scheduledAt)}
            </Chip>
          ) : (
            <Chip>{match.status === 'abandoned' ? 'Abandoned' : 'Final'}</Chip>
          )}
          <span className="match-card-format">
            {match.oversPerInnings} overs{match.singleBatting ? ' · Single bat' : ''}
          </span>
        </div>
        {featured ? <ArrowUpRight size={20} /> : <ChevronRight size={19} />}
      </div>
      <div className="match-card-teams">
        {[match.teamA, match.teamB].map((team, index) => {
          const teamId = idOf(team);
          const score = innings.filter((row) => row.battingTeam === teamId).at(-1);
          const isBatting = live && current?.battingTeam === teamId;
          return (
            <div
              className={'match-team-row ' + (isBatting ? 'is-batting' : '')}
              key={teamId || index}
            >
              <TeamMark team={team} alternate={index === 1} />
              <span className="match-team-name">
                <strong>
                  {team?.name || 'Team'}
                  {isBatting && <span className="batting-dot" aria-label="Batting" />}
                </strong>
                {featured && <small>{team?.shortName}</small>}
              </span>
              {score ? (
                <span className="match-team-score">
                  <AnimatedNumber value={score.runs + '/' + score.wickets} />
                  <small>
                    {overs(score.legalBalls, score.ballsPerOver || match.ballsPerOver)} ov
                  </small>
                </span>
              ) : (
                live && <span className="match-team-yet">Yet to bat</span>
              )}
            </div>
          );
        })}
      </div>
      {live && (
        <span className="progress">
          <span style={{ '--progress': progress + '%' }} />
        </span>
      )}
      <div className="match-card-footer">
        <span className={result || chase ? 'text-green' : 'inline'}>
          {result || chase || (
            <>
              <MapPin size={14} />
              {match.venue}
            </>
          )}
        </span>
        {live && (
          <span className="watch-chip">
            <Play size={12} fill="currentColor" /> Live
          </span>
        )}
      </div>
    </Link>
  );
}

export function MatchCards({ matches }) {
  return (
    <div className="matches-grid">
      {matches.map((match) => (
        <MatchCard key={match._id} match={match} />
      ))}
    </div>
  );
}
