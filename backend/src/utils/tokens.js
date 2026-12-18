import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { sha256 } from './helpers.js';

export const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const REFRESH_COOKIE = 'keb_refresh_token';

export function signAccessToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, env.jwtAccessSecret, {
    algorithm: 'HS256',
    expiresIn: ACCESS_TTL_SECONDS,
  });
}

/** Returns the decoded payload, or null if invalid/expired. */
export function verifyAccessToken(token) {
  try {
    return jwt.verify(token, env.jwtAccessSecret, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
}

/** Create a refresh JWT (unique jti) plus its SHA-256 hash and expiry for storage. */
export function createRefreshToken(userId) {
  const token = jwt.sign({ sub: userId, jti: crypto.randomUUID() }, env.jwtRefreshSecret, {
    algorithm: 'HS256',
    expiresIn: Math.floor(REFRESH_TTL_MS / 1000),
  });
  return { token, hash: sha256(token), expiresAt: new Date(Date.now() + REFRESH_TTL_MS) };
}

export function verifyRefreshToken(token) {
  try {
    return jwt.verify(token, env.jwtRefreshSecret, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
}

// Scoped to the auth routes so the cookie is not sent with every API call.
const cookieBase = () => ({
  httpOnly: true,
  secure: env.isProduction,
  sameSite: env.isProduction ? 'strict' : 'lax',
  path: '/api/v1/auth',
});

export const setRefreshCookie = (res, token) =>
  res.cookie(REFRESH_COOKIE, token, { ...cookieBase(), maxAge: REFRESH_TTL_MS });

export const clearRefreshCookie = (res) => res.clearCookie(REFRESH_COOKIE, cookieBase());

/** Signature the (sandbox) gateway attaches to a payment: HMAC-SHA256(orderId|paymentId). */
export const computePaymentSignature = (gatewayOrderId, gatewayPaymentId) =>
  crypto
    .createHmac('sha256', env.paymentHmacSecret)
    .update(`${gatewayOrderId}|${gatewayPaymentId}`)
    .digest('hex');

/** Stable sandbox payment id derived from the order id (so idempotent replays match). */
export const sandboxPaymentId = (gatewayOrderId) =>
  `pay_sbx_${crypto
    .createHmac('sha256', env.paymentHmacSecret)
    .update(`sandbox:${gatewayOrderId}`)
    .digest('hex')
    .slice(0, 20)}`;
