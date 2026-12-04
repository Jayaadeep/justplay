import { Undo2 } from 'lucide-react';
import { currentFielding, eligibleBatters, eligibleBowlers } from '@just-play/cricket';
import { ChoiceList } from '@/components/common/PlayerLookup';
import { OverChips } from '@/components/scoring/ScoreboardParts';
import { Button, Chip } from '@/components/ui';

const options = (players) =>
  players.map((player) => ({ id: player.playerId, label: player.name, person: player }));

export default function BowlerPicker({ modal, game, innings, overEnded, canUndo, onPick, onUndo }) {
  const candidates =
    modal === 'keeper'
      ? currentFielding(game).filter((person) => person.playerId !== innings.bowler)
      : modal === 'next'
        ? eligibleBatters(game)
        : modal === 'award'
          ? [...game.definition.lineup.teamA, ...game.definition.lineup.teamB]
          : eligibleBowlers(game, { replacing: !innings.needsBowler });

  return (
    <div className="stack-sm">
      {modal === 'over' &&
        (overEnded ? (
          <>
            <OverChips innings={innings} summary={innings.overSummaries.at(-1)} fill={false} />
            <div className="spread">
              <p>{innings.overSummaries.at(-1)?.runs} runs in the over</p>
              {innings.overSummaries.at(-1)?.maiden && <Chip selected>Maiden</Chip>}
            </div>
            <h3>Choose the next bowler</h3>
          </>
        ) : (
          <p className="muted">Wicket fell — choose the next bowler to continue.</p>
        ))}
      <ChoiceList
        items={options(candidates)}
        selected={modal === 'award' ? game.playerOfMatch : undefined}
        onPick={(playerId) =>
          onPick({
            type:
              modal === 'next'
                ? 'next-batter'
                : modal === 'award'
                  ? 'award'
                  : modal === 'keeper'
                    ? 'change-keeper'
                    : 'change-bowler',
            playerId,
            midOver: modal === 'bowler',
          })
        }
      />
      {modal === 'over' && (
        <Button variant="ghost" disabled={!canUndo} onClick={onUndo}>
          <Undo2 size={17} /> Undo last ball
        </Button>
      )}
    </div>
  );
}
