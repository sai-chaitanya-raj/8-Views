const express = require('express');
const app = express();
const healthRoutes = require('./routes/health.routes');
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use('/api/health', healthRoutes);
app.get('/', (req, res) => {
  res.status(200).json({
    success:true,
    message: 'Welcome to Client Task Tracker API',
  });
});
module.exports = app;
