import { useState } from 'react';
import { Ellipsis, FilePenLine, Link2, Undo2 } from 'lucide-react';
import { Button, SelectField } from '@/components/ui';
import { extras, RunChips } from '@/components/scoring/scoringHelpers';
import './RunPad.css';

export default function RunPad({ active, canUndo, note, onRun, onView, onUndo, onShare }) {
  return (
    <div className="score-actions">
      <div className="score-actions-head">
        <strong>Score delivery</strong>
        <Button variant="ghost" onClick={() => onView('note')}>
          <FilePenLine size={16} />
          {note ? 'Edit note' : 'Add note'}
        </Button>
      </div>
      <div className="run-pad">
        {[0, 1, 2, 3, 4, 6].map((run) => (
          <Button
            key={run}
            variant={run === 6 ? 'primary' : 'secondary'}
            className={run === 4 ? 'run-four' : ''}
            disabled={!active}
            onClick={() => onRun(run)}
          >
            {run}
          </Button>
        ))}
        {['wide', 'no-ball', 'wicket'].map((kind) => (
          <Button
            key={kind}
            variant={kind === 'wicket' ? 'danger' : 'secondary'}
            className="run-label"
            disabled={!active}
            onClick={() => onView(kind)}
          >
            {extras[kind] || 'Wicket'}
          </Button>
        ))}
      </div>
      <div className="run-secondary">
        {['bye', 'leg-bye'].map((kind) => (
          <Button key={kind} variant="secondary" disabled={!active} onClick={() => onView(kind)}>
            {extras[kind]}
          </Button>
        ))}
        <Button variant="secondary" disabled={!canUndo} onClick={onUndo}>
          <Undo2 size={15} /> Undo
        </Button>
        <Button variant="secondary" onClick={() => onView('menu')}>
          <Ellipsis size={17} /> More
        </Button>
      </div>
      <div className="score-action-foot">
        <Button variant="ghost" onClick={onShare}>
          <Link2 size={17} /> Share live link
        </Button>
      </div>
    </div>
  );
}

export function ExtraSheet({ kind, onConfirm }) {
  const illegal = ['wide', 'no-ball'].includes(kind);
  const [runs, setRuns] = useState(illegal ? 0 : 1);
  const [as, setAs] = useState('bat');
  return (
    <div className="stack">
      <p>
        {illegal
          ? 'One automatic extra. Add any runs from the delivery.'
          : 'How many runs were completed?'}
      </p>
      <RunChips value={runs} onChange={setRuns} />
      {kind === 'no-ball' && runs > 0 && (
        <SelectField
          label="Credit additional runs as"
          value={as}
          onChange={(event) => setAs(event.target.value)}
        >
          <option value="bat">Bat runs</option>
          <option value="extra">No-ball extras</option>
          <option value="bye">Byes</option>
          <option value="leg-bye">Leg byes</option>
        </SelectField>
      )}
      <Button
        className="button-block"
        disabled={!illegal && !runs}
        onClick={() =>
          onConfirm({
            type: 'ball',
            runsOffBat: kind === 'no-ball' && as === 'bat' ? runs : 0,
            extraType: kind,
            extraRuns: illegal ? 1 + (kind === 'no-ball' && as === 'bat' ? 0 : runs) : runs,
            noBallRunsAs: ['bye', 'leg-bye'].includes(as) ? as : undefined,
          })
        }
      >
        Confirm {runs + Number(illegal)} {runs + Number(illegal) === 1 ? 'run' : 'runs'}
      </Button>
    </div>
  );
}
