
import 'dotenv/config';

import app from './app.js';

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
