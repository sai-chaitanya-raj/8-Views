import 'dotenv/config';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { getAllowedOrigins, isProduction } from './config/env.js';
import { globalRateLimiter } from './middleware/rateLimit.middleware.js';
import notFound from './middleware/notFound.middleware.js';
import errorHandler from './middleware/error.middleware.js';
import clientRoutes from './routes/client.routes.js';
import taskRoutes from './routes/task.routes.js';
import healthRoutes from './routes/health.routes.js';
import authRoutes from './routes/auth.routes.js';
import orgRoutes from './routes/org.routes.js';
import hierarchyRoutes from './routes/hierarchy.routes.js';
import analyticsRoutes from './routes/analytics.routes.js';
import graphRoutes from './routes/graph.routes.js';

const app = express();
const allowedOrigins = getAllowedOrigins();

app.disable('x-powered-by');
if (isProduction() || process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

if (isProduction() && process.env.ENFORCE_HTTPS === 'true') {
  app.use((req, res, next) => {
    const isHealth =
      req.path === '/api/health' || req.path === '/api/v1/health';
    const isHttps =
      req.secure || req.headers['x-forwarded-proto'] === 'https';
    if (!isHealth && !isHttps) {
      return res.status(403).json({
        success: false,
        message: 'HTTPS is required in production',
      });
    }
    return next();
  });
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      const err = new Error('Not allowed by CORS');
      err.statusCode = 403;
      return callback(err);
    },
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
      'X-Expected-Updated-At',
    ],
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  })
);

app.use(globalRateLimiter);
app.use(cookieParser());
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

app.use('/api/v1/health', healthRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1', clientRoutes);
app.use('/api/v1', taskRoutes);
app.use('/api/v1/hierarchy', hierarchyRoutes);
app.use('/api/v1/analytics', analyticsRoutes);
app.use('/api/v1/graph', graphRoutes);
app.use('/api/v1', orgRoutes);

app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api', clientRoutes);
app.use('/api', taskRoutes);
app.use('/api/hierarchy', hierarchyRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/graph', graphRoutes);
app.use('/api', orgRoutes);

app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Welcome to Client Task Tracker API',
  });
});

app.use(notFound);
app.use(errorHandler);

export default app;
