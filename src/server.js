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

/* ==================================================
   DATABASE INITIALIZATION
================================================== */
initDatabase();

/* ==================================================
   MIDDLEWARE
================================================== */

// Enable Cross-Origin Requests
app.use(cors());

// HTTP Request Logger
app.use(morgan('dev'));

// GitHub Webhook Raw Body Parser
// Must be before express.json() for signature verification
app.use('/webhook', express.raw({ type: 'application/json' }));

// JSON & Form Data Parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

/* ==================================================
   STATIC FILES
================================================== */

// Serve Dashboard UI
app.use(express.static(path.join(__dirname, '../public')));

/* ==================================================
   ROUTES
================================================== */

// GitHub Webhook Endpoint
app.use('/webhook', webhookRouter);

// Dashboard API Routes
app.use('/api', dashboardRouter);

// Home Route
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Health Check Endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    status: 'online',
    service: 'GitGuard AI',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  });
});

/* ==================================================
   ERROR HANDLER
================================================== */
app.use((err, req, res, next) => {
  console.error('❌ Unhandled Error:', err);

  res.status(500).json({
    success: false,
    message: 'Internal Server Error',
    error: err.message
  });
});

/* ==================================================
   SERVER START
================================================== */
app.listen(PORT, () => {
  console.log(`
====================================================
🚀 GitGuard AI - PR Sentinel
====================================================

📍 Server      : http://localhost:${PORT}
🔗 Webhook API : http://localhost:${PORT}/webhook/github
📊 Dashboard   : http://localhost:${PORT}
❤️ Health Check: http://localhost:${PORT}/health

====================================================
Server started successfully!
====================================================
`);
});

module.exports = app;