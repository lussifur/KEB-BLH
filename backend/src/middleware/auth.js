import { query } from '../config/db.js';
import { AppError, USER_COLUMNS, asyncHandler } from '../utils/helpers.js';
import { verifyAccessToken } from '../utils/tokens.js';

/**
 * Verifies the Bearer access token and loads the live user row (so deleted or
 * disabled accounts and role changes take effect immediately). Sets req.user.
 */
export const requireAuth = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw new AppError(401, 'Authentication required.', 'UNAUTHENTICATED');
  }

  const payload = verifyAccessToken(token);
  if (!payload?.sub) {
    throw new AppError(401, 'Session expired. Please log in again.', 'TOKEN_INVALID');
  }

  const { rows } = await query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1 AND deleted_at IS NULL`, [
    payload.sub,
  ]);
  const user = rows[0];
  if (!user || user.account_status === 'disabled') {
    throw new AppError(401, 'Account is not available.', 'TOKEN_INVALID');
  }

  req.user = user;
  next();
});

/** RBAC guard: use after requireAuth. */
export const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new AppError(403, 'You do not have permission to perform this action.', 'FORBIDDEN'));
    }
    next();
  };
