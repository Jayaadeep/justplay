import { useState } from 'react';
import { ChevronRight, Radio, TimerReset, Trophy } from 'lucide-react';
import { nextInningsTeams, overText, teamPlayers } from '@just-play/cricket';
import { resultText } from '@/components/matches/MatchCard';
import { Bat, Button } from '@/components/ui';
import { PlayerSelect } from '@/components/scoring/scoringHelpers';
import './InningsBreak.css';

export default function InningsBreak({
  game,
  match,
  innings,
  team,
  setup,
  matchId,
  back,
  onStart,
  onOpenNext,
  onAcceptTie,
  onAward,
}) {
  if (game.status === 'upcoming') {
    return (
      <div className="score-intermission card">
        <div className="empty-art">
          <Bat />
        </div>
        <h1>{setup ? 'Ready to score?' : 'Finish setting up'}</h1>
        <p>
          {setup
            ? 'Start the first innings when the players are ready.'
            : 'Record the toss and choose the opening players.'}
        </p>
        {setup ? (
          <Button onClick={onStart}>
            <Radio size={18} /> Start scoring
          </Button>
        ) : (
          <Button to={'/score?setup=' + matchId}>Set up the match</Button>
        )}
      </div>
    );
  }

  if (game.status === 'innings-break') {
    return (
      <div className="score-intermission card">
        <div className="empty-art">
          <TimerReset />
        </div>
        <h1>
          {game.interval === 'tied'
            ? 'Scores are level'
            : game.interval === 'super-chase'
              ? 'Super Over break'
              : 'Innings break'}
        </h1>
        <p>
          {team?.name} {innings.runs}/{innings.wickets} ·{' '}
          {overText(innings.legalBalls, innings.ballsPerOver)} overs
        </p>
        {game.interval !== 'tied' && (
          <div className="target-box">
            <span>Target</span>
            <strong>{innings.runs + 1}</strong>
          </div>
        )}
        <div className="inline wrap">
          <Button onClick={onOpenNext}>
            {game.interval === 'tied' ? 'Start Super Over' : 'Start next innings'}{' '}
            <ChevronRight size={18} />
          </Button>
          {game.interval === 'tied' && (
            <Button variant="secondary" onClick={onAcceptTie}>
              Record a tie
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (['completed', 'abandoned'].includes(game.status)) {
    return (
      <div className="score-intermission card">
        <div className="empty-art">
          <Trophy />
        </div>
        <h1>{resultText({ ...match, result: game.result })}</h1>
        <p>{game.result?.reason || 'Match complete'}</p>
        <div className="inline wrap">
          <Button to={back}>View scorecard</Button>
          {game.status === 'completed' && game.result.type !== 'no-result' && (
            <Button variant="secondary" onClick={onAward}>
              {game.playerOfMatch ? 'Change award' : 'Player of the match'}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return null;
}

export function OpenInnings({ game, onConfirm }) {
  const { battingTeam, bowlingTeam } = nextInningsTeams(game);
  const batting = teamPlayers(game, battingTeam);
  const bowling = teamPlayers(game, bowlingTeam);
  const singleBatting = Boolean(game.definition.singleBatting);
  const slots = singleBatting
    ? [
        ['striker', 'Opening batter', batting],
        ['bowler', 'Opening bowler', bowling],
      ]
    : [
        ['striker', 'Opening batter', batting, 'nonStriker'],
        ['nonStriker', 'Non-striker', batting, 'striker'],
        ['bowler', 'Opening bowler', bowling, 'keeper'],
        ['keeper', 'Wicketkeeper', bowling, 'bowler'],
      ];
  const [picks, setPicks] = useState({});
  return (
    <div className="stack">
      {slots.map(([key, label, list, other]) => (
        <PlayerSelect
          key={key}
          label={label}
          items={other ? list.filter((item) => item.playerId !== picks[other]) : list}
          value={picks[key]}
          onChange={(value) => setPicks({ ...picks, [key]: value })}
        />
      ))}
      <Button
        disabled={!slots.every(([key]) => picks[key])}
        onClick={() => onConfirm({ type: 'open-innings', ...picks })}
      >
        Start innings
      </Button>
    </div>
  );
}
