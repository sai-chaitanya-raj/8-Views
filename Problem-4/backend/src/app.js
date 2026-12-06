require('dotenv').config();
const cors = require('cors');
const notFound = require('./middleware/notFound.middleware');
const errorHandler = require('./middleware/error.middleware');
const clientRoutes = require('./routes/client.routes');
const taskRoutes = require('./routes/task.routes');
const express = require('express');
const app = express();
const healthRoutes = require('./routes/health.routes');
const authRoutes = require('./routes/auth.routes');
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true,
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api', clientRoutes);
app.use('/api', taskRoutes);
app.get('/', (req, res) => {
  res.status(200).json({
    success:true,
    message: 'Welcome to Client Task Tracker API',
  });
});
app.use(notFound);
app.use(errorHandler);
module.exports = app;
