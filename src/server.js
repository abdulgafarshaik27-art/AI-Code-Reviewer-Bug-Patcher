
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');
const { initDatabase } = require('./database');
const webhookRouter = require('./webhook/webhookHandler');
const dashboardRouter = require('./dashboard/dashboardRouter');

const app = express();
const PORT = process.env.PORT || 3000;

// Initialize SQLite database
initDatabase();

// Middleware
app.use(cors());
app.use(morgan('dev'));

// IMPORTANT: Raw body parser for webhook signature verification (must come before express.json)
app.use('/webhook', express.raw({ type: 'application/json' }));

// JSON parser for all other routes
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static files for dashboard
app.use(express.static(path.join(__dirname, '../public')));

// Routes
app.use('/webhook', webhookRouter);
app.use('/api', dashboardRouter);

// Dashboard home
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'online',
    service: 'GitGuard AI',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error', message: err.message });
});

app.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════╗
║         GitGuard AI - PR Sentinel         ║
║   Automated Code Review on Every Push     ║
╠═══════════════════════════════════════════╣
║  Server running on http://localhost:${PORT}  ║
║  Webhook endpoint: /webhook/github        ║
║  Dashboard:        http://localhost:${PORT}  ║
╚═══════════════════════════════════════════╝
  `);
});

module.exports = app;


