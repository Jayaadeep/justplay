import {
  activeInnings,
  applyAction,
  effectiveEvents,
  prepareUndo,
  replayGame,
  RulesError,
} from './engine.js';

export function projectOperation(game, history, operation) {
  const { clientEventId: id, action: requested, inningsNumber: expected } = operation;
  const current = activeInnings(game)?.number || 0;
  if (expected !== undefined && expected !== current) {
    throw new RulesError(
      'The match has moved to another innings. Review this action before retrying.',
    );
  }
  let action = requested;
  let undone;
  if (action.type === 'undo') {
    const prepared = prepareUndo(history, game);
    if (requested.targetId && requested.targetId !== prepared.targetId) {
      throw new RulesError(
        'Another delivery was recorded first. Review the latest ball before undoing.',
      );
    }
    ({ action, undone } = prepared);
  }
  if (
    action.type === 'edit' &&
    !effectiveEvents(history).some(
      (entry) => entry.id === action.targetId && entry.action.type === 'ball',
    )
  ) {
    throw new RulesError('That delivery is no longer available to edit.');
  }

  const entry = { id, inningsNumber: current, action };
  if (['edit', 'undo'].includes(action.type)) {
    let next;
    try {
      next = replayGame(game.definition, [...history, entry]);
    } catch (error) {
      if (error instanceof RulesError && action.type === 'edit') {
        throw new RulesError('That edit makes a later action invalid. ' + error.message);
      }
      throw error;
    }
    return { game: next, entry, undone };
  }
  const { game: next, delivery } = applyAction(game, action, id);
  if (action.type === 'start' || action.type === 'open-innings')
    entry.inningsNumber = activeInnings(next).number;
  return { game: next, entry, delivery };
}
