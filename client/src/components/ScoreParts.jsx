import { motion } from 'framer-motion';
import { displayName, overText, runRates } from '@just-play/cricket';
import { AnimatedNumber, Ball, Bat, Chip } from './ui';

export const strikeRate = (row) => (row.balls ? ((100 * row.runs) / row.balls).toFixed(1) : '0.0');
export const economy = (row, ballsPerOver = 6) => {
  const bpo = Number(ballsPerOver) || 6;
  return row.legalBalls ? ((bpo * row.runs) / row.legalBalls).toFixed(1) : '0.0';
};

export function ScoreNumber({ innings }) {
  return <AnimatedNumber value={innings ? innings.runs + '/' + innings.wickets : '–'} />;
}

export function BallChip({ ball, empty = false }) {
  const text = ball?.chip || '·';
  const tone = ball
    ? ball.isWicket || text === 'W'
      ? 'wicket'
      : ball.extraType || /^(Wd|Nb|B|Lb)/.test(text)
        ? 'extra'
        : text === '4'
          ? 'four'
          : text === '6'
            ? 'six'
            : text === '·'
              ? 'dot'
              : 'run'
    : 'empty';
  return (
    <motion.span
      className={'ball-chip ball-' + (empty ? 'empty' : tone)}
      layout="position"
      initial={ball?.id ? { scale: 0.73, opacity: 0.55 } : false}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 500, damping: 29 }}
      title={ball?.commentary || undefined}
    >
      {empty ? '' : text}
    </motion.span>
  );
}

export function OverChips({ innings, fill = true, summary }) {
  const bpo = Number(innings.ballsPerOver) || 6;
  const currentOver = Math.max(
    0,
    Math.floor(innings.legalBalls / bpo) -
      Number(
        innings.needsBowler ||
          (innings.ended && innings.legalBalls % bpo === 0 && innings.legalBalls > 0),
      ),
  );
  const actual = summary
    ? summary.chips.map((chip, index) => ({ id: 'summary-' + index, chip }))
    : innings.deliveries.filter((delivery) => delivery.overNumber === currentOver);
  const empty =
    fill && !innings.ended && !summary
      ? Math.max(0, bpo - actual.filter((item) => item.legal).length)
      : 0;
  return (
    <div className="ball-chips" aria-label="Over deliveries">
      {actual.map((ball) => (
        <BallChip key={ball.id} ball={ball} />
      ))}
      {Array.from({ length: empty }, (_, index) => (
        <BallChip key={'open' + index} empty />
      ))}
    </div>
  );
}

export function Batters({ innings, game, swap }) {
  const singleBatting = Boolean(game?.definition?.singleBatting);
  const ends = singleBatting ? ['striker'] : ['striker', 'nonStriker'];
  const canSwap = Boolean(swap && !singleBatting);
  return (
    <div className="card player-stat-card">
      <div className="batter-grid player-stat-label">
        <span>{singleBatting ? 'Batter' : 'Batters'}</span>
        <span>R (B)</span>
        <span>4s</span>
        <span>6s</span>
        <span>SR</span>
      </div>
      {ends.map((end) => {
        const id = innings[end];
        const row = innings.batting[id];
        const Tag = canSwap ? 'button' : 'div';
        return (
          <Tag
            type={canSwap ? 'button' : undefined}
            onClick={canSwap ? swap : undefined}
            disabled={canSwap ? !row || !innings.striker || !innings.nonStriker : undefined}
            key={end}
            className="batter-grid batter-row"
          >
            <span
              className={end === 'striker' ? 'inline batter-name text-green' : 'inline batter-name'}
            >
              {end === 'striker' && <Bat size={16} />}
              <strong>{row ? displayName(game, id) : 'Next batter'}</strong>
            </span>
            <strong className="num">{row ? row.runs + ' (' + row.balls + ')' : '–'}</strong>
            <span>{row?.fours ?? '–'}</span>
            <span>{row?.sixes ?? '–'}</span>
            <span>{row ? strikeRate(row) : '–'}</span>
          </Tag>
        );
      })}
    </div>
  );
}

export function Bowler({ innings, game, change }) {
  const row = innings.bowling[innings.bowler];
  const Tag = change ? 'button' : 'div';
  return (
    <Tag type={change ? 'button' : undefined} className="card bowler-row" onClick={change}>
      <span className="bowler-icon">
        <Ball size={20} />
      </span>
      <span className="list-row-text">
        <strong>{displayName(game, innings.bowler)}</strong>
        <small>Bowler</small>
      </span>
      <div className="bowler-figures">
        <strong>
          {row
            ? [
                overText(row.legalBalls, innings.ballsPerOver),
                row.maidens,
                row.runs,
                row.wickets,
              ].join('–')
            : '0.0–0–0–0'}
        </strong>
        <small>{row ? economy(row, innings.ballsPerOver) : '0.0'} economy</small>
      </div>
    </Tag>
  );
}

export function ScoreHero({ innings, team, feedback, children }) {
  const rates = runRates(innings);
  return (
    <div
      className={'score-hero card ' + (feedback ? 'score-feedback-' + feedback.toLowerCase() : '')}
    >
      <div>
        <span className="score-team">{team}</span>
        <div className="score-number">
          <ScoreNumber innings={innings} />
        </div>
        <p className="muted num">
          {overText(innings.legalBalls, innings.ballsPerOver)} / {innings.limitOvers} overs
        </p>
      </div>
      <div className="score-rate">
        {innings.target && (
          <Chip selected>
            Need {rates.needed} off {rates.remaining}
          </Chip>
        )}
        <span className="caption">Current run rate</span>
        <strong>{rates.current.toFixed(2)}</strong>
        {innings.target && rates.required !== null && (
          <small className="caption">Required {rates.required.toFixed(2)}</small>
        )}
      </div>
      {children}
    </div>
  );
}

export function dismissalText(row, game) {
  const value = row.dismissal;
  if (!value) return row.status === 'waiting' ? 'Did not bat' : 'not out';
  const player = (id) => displayName(game, id);
  const bowler = value.bowlerId ? ' b ' + player(value.bowlerId) : '';
  if (value.type === 'caught') return 'c ' + player(value.fielderId) + bowler;
  if (value.type === 'stumped') return 'st ' + player(value.fielderId) + bowler;
  if (value.type === 'bowled') return bowler.trim();
  if (value.type === 'lbw' || value.type === 'hit wicket') return value.type + bowler;
  if (value.type === 'run out') return 'run out (' + player(value.fielderId) + ')';
  return value.type;
}
