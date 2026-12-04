export class HttpError extends Error {
  constructor(status, message, code = 'REQUEST_FAILED') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function success(res, data = null, status = 200) {
  return res.status(status).json({ success: true, data, error: null });
}

export function notFound(message = 'We couldn’t find that page.') {
  throw new HttpError(404, message, 'NOT_FOUND');
}

export function forbidden(message = 'You don’t have access to this action.') {
  throw new HttpError(403, message, 'FORBIDDEN');
}
