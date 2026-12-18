import { AppError } from '../utils/helpers.js';
import { env } from '../config/env.js';

export const notFoundHandler = (req, _res, next) => {
  next(new AppError(404, `Route not found: ${req.method} ${req.path}`, 'NOT_FOUND'));
};

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let status = 500;
  let message = 'Something went wrong. Please try again.';
  let code = 'INTERNAL_ERROR';

  if (err instanceof AppError) {
    ({ status, message, code } = err);
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    message = 'Request body is not valid JSON.';
    code = 'BAD_JSON';
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    message = 'Request body is too large.';
    code = 'PAYLOAD_TOO_LARGE';
  } else if (err?.code === '22P02') {
    // PostgreSQL invalid text representation (e.g. malformed UUID)
    status = 400;
    message = 'Invalid identifier supplied.';
    code = 'BAD_REQUEST';
  } else if (err?.message?.includes('not allowed by CORS')) {
    status = 403;
    message = 'Origin not allowed.';
    code = 'CORS';
  }

  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}`, err);
  }

  if (res.headersSent) return;
  res.status(status).json({
    error: { message, code, ...(env.isProduction || status < 500 ? {} : { detail: err?.message }) },
  });
}
