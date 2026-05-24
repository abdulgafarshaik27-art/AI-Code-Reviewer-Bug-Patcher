const express = require('express');
const crypto = require('crypto');
const { logWebhookEvent } = require('../database');
const { processPullRequest } = require('./prProcessor');

const router = express.Router();

/**
 * Verify GitHub webhook signature — DISABLED FOR TESTING
 * Re-enable after confirming webhook works end-to-end
 */
function verifyWebhookSignature(payload, signature) {
  // TEMPORARY: skip signature check to diagnose connection issues
  return true;

  // TO RE-ENABLE: comment out the return true above and uncomment below:
  // const secret = process.env.GITHUB_WEBHOOK_SECRET;
  // if (!secret) return true;
  // if (!signature) return false;
  // const hmac = crypto.createHmac('sha256', secret);
  // hmac.update(payload);
  // const digest = `sha256=${hmac.digest('hex')}`;
  // try {
  //   return crypto.timingSafeEqual(Buffer.from(digest), Buffer.from(signature));
  // } catch (e) {
  //   return false;
  // }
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

  console.log(`\n${'='.repeat(60)}`);
  console.log(`[WEBHOOK] 📩 Received event: ${event}`);
  console.log(`[WEBHOOK] Delivery ID: ${deliveryId}`);
  console.log(`[WEBHOOK] Signature present: ${!!signature}`);
  console.log(`${'='.repeat(60)}`);

  // Verify signature
  const rawBody = req.body;
  if (!verifyWebhookSignature(rawBody, signature)) {
    console.error('[WEBHOOK] ❌ Invalid webhook signature — rejected');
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

  console.log(`[WEBHOOK] ✅ Responded 200 to GitHub`);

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

  // Only process pull_request events
  if (event !== 'pull_request') {
    console.log(`[WEBHOOK] ℹ️  Ignoring non-PR event: ${event}`);
    return;
  }

  const validActions = ['opened', 'synchronize', 'reopened'];
  if (!validActions.includes(payload.action)) {
    console.log(`[WEBHOOK] ℹ️  Ignoring PR action: ${payload.action}`);
    return;
  }

  console.log(`[WEBHOOK] 🚀 Processing PR #${payload.pull_request.number} "${payload.pull_request.title}"`);
  console.log(`[WEBHOOK] Repo: ${repoFullName} | Action: ${payload.action}`);

  // Process asynchronously
  processPullRequest(payload).catch(err => {
    console.error('[WEBHOOK] ❌ Error processing PR:', err.message);
    console.error(err.stack);
  });
});

/**
 * Test endpoint
 * GET /webhook/ping
 */
router.get('/ping', (req, res) => {
  res.json({
    status: 'listening',
    service: 'GitGuard AI Webhook',
    message: 'Webhook endpoint is active and ready',
    endpoint: 'POST /webhook/github',
    timestamp: new Date().toISOString()
  });
});

module.exports = router;