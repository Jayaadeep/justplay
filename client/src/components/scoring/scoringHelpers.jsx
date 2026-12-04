import { Chip, SelectField } from '@/components/ui';

export const runOptions = [0, 1, 2, 3, 4, 5, 6];

export const extras = {
  wide: 'Wide',
  'no-ball': 'No Ball',
  bye: 'Bye',
  'leg-bye': 'Leg Bye',
};

export const scoreMenu = [
  ['retire', 'Retire batter'],
  ['bowler', 'Change bowler'],
  ['keeper', 'Change keeper'],
  ['penalty', 'Penalty runs'],
  ['end-innings', 'End innings'],
  ['end-match', 'End match'],
  ['share', 'Share link'],
];

export function RunChips({ value, onChange, min = 0 }) {
  return (
    <div className="inline wrap run-chips">
      {runOptions
        .filter((run) => run >= min)
        .map((run) => (
          <Chip key={run} selected={run === value} onClick={() => onChange(run)}>
            {run}
          </Chip>
        ))}
    </div>
  );
}

export function PlayerSelect({ label, items, value, onChange }) {
  return (
    <SelectField
      label={label}
      value={value || ''}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">Choose a player</option>
      {items.map((player) => (
        <option value={player.playerId} key={player.playerId}>
          {player.name}
        </option>
      ))}
    </SelectField>
  );
}
