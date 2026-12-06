
require('dotenv').config();

const app = require('./app');

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});

// Handle unexpected errors
process.on('unhandledRejection', (error) => {
  console.error('Unhandled rejection:', error);

  server.close(() => {
    process.exit(1);
  });
});
