import { api } from '@/api/apiClient';

export function sendScore(path, operation) {
  const { action, ...envelope } = operation;
  const { type, ...payload } = action;
  if (type === 'ball')
    return api(path + '/balls', { method: 'POST', body: { ...envelope, ...payload } });
  if (type === 'undo')
    return api(path + '/balls/last', { method: 'DELETE', body: { ...envelope, ...payload } });
  if (type === 'edit')
    return api(path + '/balls/' + action.targetId, {
      method: 'PATCH',
      body: { ...envelope, ball: action.ball },
    });
  if (type === 'end-innings') return api(path + '/end-innings', { method: 'POST', body: envelope });
  if (['accept-tie', 'end-match', 'award'].includes(type))
    return api(path + '/complete', { method: 'POST', body: { ...envelope, action } });
  return api(path + '/actions', { method: 'POST', body: { ...envelope, action } });
}
