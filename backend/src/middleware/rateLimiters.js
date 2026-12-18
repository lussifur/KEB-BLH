import { rateLimit } from 'express-rate-limit';

const build = (options) =>
  rateLimit({
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({
        error: { message: 'Too many requests. Please wait a while and try again.', code: 'RATE_LIMITED' },
      }),
    ...options,
  });

/** Applied to the whole /auth router (includes the silent /refresh call made on every page load). */
export const authLimiter = build({ windowMs: 15 * 60 * 1000, limit: 300 });

/** Login / register / password reset: brute-force and abuse protection (per IP). */
export const sensitiveAuthLimiter = build({ windowMs: 15 * 60 * 1000, limit: 20 });

/** Failed logins only count toward the limit. */
export const loginLimiter = build({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
});

/** Public contact form. */
export const contactLimiter = build({ windowMs: 60 * 60 * 1000, limit: 10 });

/** Public membership applications and guest room applications (separate counters). */
export const applicationLimiter = build({ windowMs: 60 * 60 * 1000, limit: 10 });
export const guestBookingLimiter = build({ windowMs: 60 * 60 * 1000, limit: 10 });
export const guestPaymentLimiter = build({ windowMs: 15 * 60 * 1000, limit: 20 });
