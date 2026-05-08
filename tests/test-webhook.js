/**
 * GitGuard AI — Test Suite
 * Run: node tests/test-webhook.js
 * 
 * Tests:
 * 1. Health check
 * 2. Webhook ping
 * 3. Simulated PR webhook event
 * 4. Test review API (AI analysis)
 */

const http = require('http');
const https = require('https');
const crypto = require('crypto');

const BASE_URL = process.env.TEST_URL || 'http://localhost:3000';
const WEBHOOK_SECRET = process.env.GITHUB_WEBHOOK_SECRET || '';

let passed = 0;
let failed = 0;

// ── HTTP helper ──────────────────────────────────────────────────────────────
function request(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.request(url, options, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data), raw: data });
        } catch {
          resolve({ status: res.statusCode, body: null, raw: data });
        }
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function sign(payload) {
  if (!WEBHOOK_SECRET) return null;
  const hmac = crypto.createHmac('sha256', WEBHOOK_SECRET);
  hmac.update(payload);
  return `sha256=${hmac.digest('hex')}`;
}

// ── Test runner ──────────────────────────────────────────────────────────────
function test(name, fn) {
  return fn().then(() => {
    console.log(`  ✅ ${name}`);
    passed++;
  }).catch(err => {
    console.log(`  ❌ ${name}: ${err.message}`);
    failed++;
  });
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg || 'Assertion failed');
}

// ── Tests ────────────────────────────────────────────────────────────────────
async function runTests() {
  console.log('\n╔══════════════════════════════════════╗');
  console.log('║    GitGuard AI — Test Suite           ║');
  console.log('╚══════════════════════════════════════╝\n');

  // ── 1. Health Check ────────────────────────────────────────────────────────
  console.log('📋 1. Server Health');
  await test('GET /health returns 200', async () => {
    const res = await request(`${BASE_URL}/health`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.body.status === 'online', 'Expected status:online');
    assert(res.body.service === 'GitGuard AI', 'Expected service:GitGuard AI');
  });

  // ── 2. Webhook Ping ────────────────────────────────────────────────────────
  console.log('\n📋 2. Webhook Endpoint');
  await test('GET /webhook/ping returns listener status', async () => {
    const res = await request(`${BASE_URL}/webhook/ping`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.body.status === 'listening', 'Expected status:listening');
  });

  // ── 3. Webhook Signature Rejection ────────────────────────────────────────
  console.log('\n📋 3. Webhook Security');
  await test('POST /webhook/github with bad signature returns 401 (only if secret is set)', async () => {
    if (!WEBHOOK_SECRET) {
      console.log('     (skipped — GITHUB_WEBHOOK_SECRET not set, running in dev mode)');
      return; // Pass silently
    }
    const payload = JSON.stringify({ action: 'opened' });
    const res = await request(`${BASE_URL}/webhook/github`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GitHub-Event': 'pull_request',
        'X-Hub-Signature-256': 'sha256=invalidsignature',
        'X-GitHub-Delivery': 'test-delivery-001'
      }
    }, payload);
    assert(res.status === 401, `Expected 401, got ${res.status}`);
  });

  // ── 4. Simulated PR Webhook ────────────────────────────────────────────────
  console.log('\n📋 4. PR Webhook Processing');
  await test('POST valid PR webhook event accepted (200)', async () => {
    const prPayload = JSON.stringify({
      action: 'opened',
      number: 42,
      pull_request: {
        number: 42,
        title: 'Test PR: Fix authentication bug',
        html_url: 'https://github.com/test/repo/pull/42',
        user: { login: 'testuser' },
        head: { sha: 'abc123def456' },
        base: { sha: 'base456' }
      },
      repository: {
        name: 'test-repo',
        full_name: 'testorg/test-repo',
        owner: { login: 'testorg' }
      }
    });

    const headers = {
      'Content-Type': 'application/json',
      'X-GitHub-Event': 'pull_request',
      'X-GitHub-Delivery': 'test-delivery-' + Date.now()
    };

    if (WEBHOOK_SECRET) {
      headers['X-Hub-Signature-256'] = sign(prPayload);
    }

    const res = await request(`${BASE_URL}/webhook/github`, {
      method: 'POST',
      headers
    }, prPayload);

    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.body.event === 'pull_request', 'Expected event:pull_request');
  });

  // ── 5. Dashboard Stats API ─────────────────────────────────────────────────
  console.log('\n📋 5. Dashboard API');
  await test('GET /api/stats returns stats object', async () => {
    const res = await request(`${BASE_URL}/api/stats`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.body.success === true, 'Expected success:true');
    assert(typeof res.body.data.total === 'number', 'Expected data.total to be number');
  });

  await test('GET /api/reviews returns array', async () => {
    const res = await request(`${BASE_URL}/api/reviews`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.body.success === true, 'Expected success:true');
    assert(Array.isArray(res.body.data), 'Expected data to be an array');
  });

  await test('GET /api/repos returns array', async () => {
    const res = await request(`${BASE_URL}/api/repos`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(Array.isArray(res.body.data), 'Expected data to be array');
  });

  // ── 6. Repo Settings ──────────────────────────────────────────────────────
  console.log('\n📋 6. Repository Settings');
  await test('POST /api/repos saves settings', async () => {
    const body = JSON.stringify({
      repo_full_name: 'test/gitguard-test',
      strict_mode: true,
      check_security: true,
      check_bugs: true,
      check_performance: false,
      ignore_styling: true,
      min_severity: 'medium',
      is_active: true
    });
    const res = await request(`${BASE_URL}/api/repos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, body);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.body.success === true, 'Expected success:true');
  });

  await test('GET /api/repos/:owner/:repo returns settings', async () => {
    const res = await request(`${BASE_URL}/api/repos/test/gitguard-test`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.body.data.repo_full_name === 'test/gitguard-test', 'Settings mismatch');
  });

  // ── 7. AI Test Review (only if API key available) ──────────────────────────
  console.log('\n📋 7. AI Review Engine');
  await test('POST /api/test-review triggers AI analysis', async () => {
    if (!process.env.ANTHROPIC_API_KEY) {
      console.log('     (skipped — ANTHROPIC_API_KEY not set)');
      return;
    }

    const body = JSON.stringify({
      diff: `--- a/login.js\n+++ b/login.js\n@@ -1,5 +1,8 @@\n+const password = 'admin123';\n+const query = \`SELECT * FROM users WHERE id=\${userId}\`;\n function login(user, pass) {\n-  return user === 'admin';\n+  return user === 'admin' && pass === password;\n }`,
      prTitle: 'Quick fix for login',
      repoName: 'test/repo'
    });

    const res = await request(`${BASE_URL}/api/test-review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, body);

    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.body.success === true, 'Expected success:true');
    assert(typeof res.body.data.issueCount !== 'undefined', 'Expected issueCount in response');
    console.log(`     ℹ️  AI found ${res.body.data.issueCount} issue(s) — severity: ${res.body.data.highestSeverity}`);
  });

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log('\n' + '═'.repeat(40));
  console.log(`Results: ${passed} passed, ${failed} failed`);
  if (failed === 0) {
    console.log('🎉 All tests passed! GitGuard AI is ready.\n');
  } else {
    console.log('⚠️  Some tests failed. Check the output above.\n');
    process.exit(1);
  }
}

// Wait a moment for server to start if run fresh
setTimeout(runTests, 500);
