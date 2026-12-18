import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { pool, query } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import membershipRoutes from './routes/membershipRoutes.js';
import publicRoutes from './routes/publicRoutes.js';
import bookingRoutes from './routes/bookingRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import adminContentRoutes from './routes/adminContentRoutes.js';
import masterRoutes from './routes/masterRoutes.js';
import { PUBLIC_DIR } from './utils/upload.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { asyncHandler, sendData } from './utils/helpers.js';

const app = express();

// Behind a reverse proxy (nginx, a load balancer) rate limiting needs the real client IP.
if (env.trustProxy) app.set('trust proxy', 1);

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

app.use(
  cors({
    origin(origin, callback) {
      // No Origin header = non-browser client (curl, server-to-server): allow.
      if (!origin || env.clientUrls.includes(origin)) return callback(null, true);
      return callback(new Error(`Origin ${origin} is not allowed by CORS`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
    maxAge: 600,
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Public images only (gallery, bearers, hero). Members' photos live in uploads/private and are never served here.
app.use(
  '/uploads/public',
  express.static(PUBLIC_DIR, {
    index: false,
    dotfiles: 'deny',
    maxAge: '1h',
    setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
  })
);

// ---------------------------------------------------------------- health
app.get(
  '/api/v1/health',
  asyncHandler(async (_req, res) => {
    try {
      await query('SELECT 1');
    } catch (err) {
      console.error('[health] Database check failed:', err.message);
      return res.status(503).json({
        error: { message: 'Database unavailable.', code: 'DB_DOWN' },
      });
    }
    sendData(res, { status: 'ok', database: 'up', uptimeSeconds: Math.round(process.uptime()), time: new Date() });
  })
);

// ---------------------------------------------------------------- routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/payments', paymentRoutes);
app.use('/api/v1/membership', membershipRoutes);
app.use('/api/v1/bookings', bookingRoutes);
app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/admin', adminContentRoutes);
app.use('/api/v1/master', masterRoutes);
app.use('/api/v1', publicRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

// ---------------------------------------------------------------- start
const server = app.listen(env.port, () => {
  console.log(`[server] KEB API listening on http://localhost:${env.port}/api/v1 (${env.nodeEnv})`);
  console.log(`[server] Allowed origins: ${env.clientUrls.join(', ')}`);
});

server.on('error', (err) => {
  console.error(`[server] Failed to start: ${err.message}`);
  process.exit(1);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down...`);
  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
