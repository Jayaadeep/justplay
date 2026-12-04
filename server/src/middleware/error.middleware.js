import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { HttpError } from '../utils/httpError.js';

export function errorHandler(error, _req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof ZodError) {
    const issues = error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    return res.status(422).json({
      success: false,
      data: null,
      error: {
        code: 'INVALID_INPUT',
        message: issues[0]?.message || 'Check the information you entered.',
        issues,
      },
    });
  }
  if (error.code === 11000)
    error = new HttpError(409, 'That value is already in use.', 'DUPLICATE');
  if (error.code === 'LIMIT_FILE_SIZE')
    error = new HttpError(413, 'That file is too large.', 'FILE_TOO_LARGE');
  if (error instanceof mongoose.Error.CastError)
    error = new HttpError(400, 'That ID isn’t valid.', 'INVALID_ID');
  const status = error.status >= 400 && error.status <= 599 ? error.status : 500;
  if (status === 500) console.error(error);
  return res.status(status).json({
    success: false,
    data: null,
    error: {
      code: error.code || 'SERVER_ERROR',
      message: status === 500 ? 'Something went wrong. Try again in a moment.' : error.message,
    },
  });
}
