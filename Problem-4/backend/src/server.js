import 'dotenv/config';

import { validateEnv, isProduction } from './config/env.js';
import app from './app.js';

validateEnv();

if (isProduction() && !process.env.REDIS_URL) {
  console.warn(
    'Warning: REDIS_URL is not configured; rate limiting is using in-memory store (single-instance only).'
  );
}

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});

process.on('unhandledRejection', (error) => {
  console.error('Unhandled rejection:', error);

  server.close(() => {
    process.exit(1);
  });
});
