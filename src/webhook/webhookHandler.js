const express = require('express');
const crypto = require('crypto');
const { logWebhookEvent } = require('../database');
const { processPullRequest } = require('./prProcessor');

const router = express.Router();

/**
 * Verify the GitHub webhook signature using HMAC-SHA256
 */
function verifyWebhookSignature(payload, signature) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) {
    console.warn('[WEBHOOK] ⚠️  No GITHUB_WEBHOOK_SECRET set — skipping signature verification (dev mode)');
    return true;
  }
  if (!signature) {
    console.error('[WEBHOOK] ❌ No signature provided in request');
    return false;
  }

  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(payload);
  const digest = `sha256=${hmac.digest('hex')}`;

  try {
    return crypto.timingSafeEqual(Buffer.from(digest), Buffer.from(signature));
  } catch (e) {
    return false;
  }
}

/**
 * Main GitHub webhook endpoint
 * POST /webhook/github
 */
router.post('/github', async (req, res) => {
  const startTime = Date.now();
  const signature = req.headers['x-hub-signature-256'];
  const event = req.headers['x-github-event'];
  const deliveryId = req.headers['x-github-delivery'];

  console.log(`\n[WEBHOOK] 📩 Received event: ${event} | Delivery: ${deliveryId}`);

  // Verify signature
  const rawBody = req.body; // This is a Buffer due to express.raw()
  if (!verifyWebhookSignature(rawBody, signature)) {
    console.error('[WEBHOOK] ❌ Invalid webhook signature — request rejected');
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }

  // Parse the JSON body
  let payload;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch (e) {
    console.error('[WEBHOOK] ❌ Failed to parse JSON payload:', e.message);
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }

  // Respond immediately to GitHub (must respond within 10s)
  res.status(200).json({
    message: 'Webhook received',
    event,
    delivery: deliveryId,
    timestamp: new Date().toISOString()
  });

  // Log the event
  const repoFullName = payload.repository?.full_name || 'unknown';
  logWebhookEvent({
    event_type: event,
    repo_full_name: repoFullName,
    payload_summary: JSON.stringify({
      action: payload.action,
      pr_number: payload.pull_request?.number,
      pr_title: payload.pull_request?.title
    }),
    processed: false
  });

  // Only process pull_request events with action: opened, synchronize, or reopened
  if (event !== 'pull_request') {
    console.log(`[WEBHOOK] ℹ️  Ignoring non-PR event: ${event}`);
    return;
  }

  const validActions = ['opened', 'synchronize', 'reopened'];
  if (!validActions.includes(payload.action)) {
    console.log(`[WEBHOOK] ℹ️  Ignoring PR action: ${payload.action}`);
    return;
  }

  console.log(`[WEBHOOK] ✅ PR #${payload.pull_request.number} "${payload.pull_request.title}" → ${payload.action}`);
  console.log(`[WEBHOOK] 📁 Repo: ${repoFullName}`);

  // Process asynchronously
  processPullRequest(payload).catch(err => {
    console.error('[WEBHOOK] ❌ Error processing PR:', err.message);
  });
});

/**
 * Test endpoint to verify webhook is reachable
 * GET /webhook/ping
 */
router.get('/ping', (req, res) => {
  res.json({
    status: 'listening',
    service: 'GitGuard AI Webhook',
    message: 'Webhook endpoint is active and ready to receive GitHub events',
    endpoint: 'POST /webhook/github',
    timestamp: new Date().toISOString()
  });
});

module.exports = router;
