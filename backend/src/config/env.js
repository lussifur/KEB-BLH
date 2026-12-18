import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Configuration sources, highest priority first (dotenv never overrides a value that is already set):
//   1. real environment variables
//   2. backend/.env      : secrets and local settings
// backend/.env holds the active connection; <repo>/.env.local is not read.
// Paths are resolved from this file, so the start directory does not matter.
const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../.env'), quiet: true });

// pg currently treats sslmode=require as full certificate verification and warns that this will
// change. Ask for verify-full explicitly so the secure behaviour is kept and the warning goes away.
const strictSsl = (url) => (url ? url.replace(/([?&]sslmode=)(prefer|require|verify-ca)\b/, '$1verify-full') : url);

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

const REQUIRED = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'PAYMENT_HMAC_SECRET'];
const missing = REQUIRED.filter((k) => !process.env[k] || !process.env[k].trim());
if (missing.length) {
  console.error(`[config] Missing required environment variables: ${missing.join(', ')}`);
  console.error('[config] Create backend/.env (see .env.example).');
  process.exit(1);
}

const SECRETS = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'PAYMENT_HMAC_SECRET'];
for (const key of SECRETS) {
  const value = process.env[key];
  const weak = value.length < 32 || value.startsWith('replace_with');
  if (weak && isProduction) {
    console.error(`[config] ${key} must be a random string of at least 32 characters in production.`);
    process.exit(1);
  }
  if (weak) console.warn(`[config] Warning: ${key} is weak. Use a long random value before deploying.`);
}
if (process.env.JWT_ACCESS_SECRET === process.env.JWT_REFRESH_SECRET) {
  console.error('[config] JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different.');
  process.exit(1);
}

// Sandbox mode: the server itself issues the checkout signature (no live gateway wired yet).
const paymentSandbox = process.env.PAYMENT_SANDBOX !== 'false';
if (paymentSandbox && isProduction) {
  console.warn('[config] Warning: PAYMENT_SANDBOX is on in production. Payments are NOT collected by a real gateway.');
}

export const env = {
  nodeEnv,
  isProduction,
  port: Number.parseInt(process.env.PORT || '5050', 10),
  clientUrls: (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // Application traffic.
  databaseUrl: strictSsl(process.env.DATABASE_URL),
  databaseDnsServer: process.env.DATABASE_DNS_SERVER || '',
  // Direct connection for schema changes (falls back to DATABASE_URL on a plain PostgreSQL server).
  databaseUrlUnpooled: strictSsl(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL),
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET,
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET,
  paymentHmacSecret: process.env.PAYMENT_HMAC_SECRET,
  paymentSandbox,
  trustProxy: process.env.TRUST_PROXY === 'true',
  // Uploaded photos: <uploadDir>/public is served at /uploads/public, <uploadDir>/private is never served.
  uploadDir: path.resolve(process.env.UPLOAD_DIR || path.join(here, '../../uploads')),
};
