const express = require('express');
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Client Task Tracker API is running',
  });
});

app.get('/', (req, res) => {
  res.status(200).json({
    message: 'Welcome to Client Task Tracker API',
  });
});
module.exports = app;
