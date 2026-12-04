import { Link } from 'react-router-dom';
import './LiveTicker.css';

export function LiveTicker({ matches = [] }) {
  if (!matches.length) return null;
  return (
    <div className="jp-ticker" role="region" aria-label="Live scores ticker">
      <div className="jp-ticker-inner">
        <span className="jp-ticker-label">
          <i aria-hidden="true" />
          LIVE NOW
        </span>
        <div className="jp-ticker-scroll">
          {matches.map((match) => {
            const innings = match.innings || [];
            const current = innings.at(-1);
            const aId = String(match.teamA?._id || match.teamA);
            const bId = String(match.teamB?._id || match.teamB);
            const scoreA = innings.filter((row) => row.battingTeam === aId).at(-1);
            const scoreB = innings.filter((row) => row.battingTeam === bId).at(-1);
            const aBatting = current?.battingTeam === aId;
            const bBatting = current?.battingTeam === bId;
            const fmtScore = (score) => (score ? `${score.runs}/${score.wickets}` : 'YTB');
            return (
              <Link key={match._id} to={'/match/' + match._id} className="jp-ticker-chip">
                <span className="jp-scope-tag">
                  {match.type === 'international' ? 'INTL' : 'LOCAL'}
                </span>
                <span className={aBatting ? 'jp-ticker-team active' : 'jp-ticker-team'}>
                  {match.teamA?.shortName} <span className="mono">{fmtScore(scoreA)}</span>
                </span>
                <span className="jp-ticker-sep">·</span>
                <span className={bBatting ? 'jp-ticker-team active' : 'jp-ticker-team'}>
                  {match.teamB?.shortName} <span className="mono">{fmtScore(scoreB)}</span>
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
