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

// Initialize database
initDatabase();

// Middleware
app.use(cors());

// Fix for ngrok on Windows
app.use((req, res, next) => {
  res.setHeader('ngrok-skip-browser-warning', 'true');
  next();
});

app.use(morgan('dev'));

// CRITICAL: Raw body ONLY for /webhook/github path
// All other routes use normal JSON parsing
app.use((req, res, next) => {
  if (req.path === '/webhook/github' && req.method === 'POST') {
    express.raw({ type: 'application/json' })(req, res, next);
  } else {
    express.json()(req, res, next);
  }
});

app.use(express.urlencoded({ extended: true }));

// Serve static files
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

// Listen on 127.0.0.1 to fix Windows IPv6/ngrok issue
app.listen(PORT, '127.0.0.1', () => {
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