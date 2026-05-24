require('dotenv').config();
const express = require('express');
const app = express();

const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());

// Home Route
app.get('/', (req, res) => {
  res.send('GitGuard AI Running...');
});

// Health Check
app.get('/health', (req, res) => {
  res.json({
    status: 'online',
    service: 'GitGuard AI'
  });
});

// Start Server
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});