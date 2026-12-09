import 'dotenv/config';
import cors from 'cors';
import notFound from './middleware/notFound.middleware.js';
import errorHandler from './middleware/error.middleware.js';
import clientRoutes from './routes/client.routes.js';
import taskRoutes from './routes/task.routes.js';
import express from 'express';
const app = express();
import healthRoutes from './routes/health.routes.js';
import authRoutes from './routes/auth.routes.js';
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
export default app;
