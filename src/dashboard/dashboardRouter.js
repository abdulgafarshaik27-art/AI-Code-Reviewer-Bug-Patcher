const express = require('express');
const {
  getReviews, getReviewStats, getRepoSettings,
  upsertRepoSettings, getAllRepoSettings
} = require('../database');

const router = express.Router();

router.get('/stats', (req, res) => {
  try {
    res.json({ success: true, data: getReviewStats() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/reviews', (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const offset = parseInt(req.query.offset) || 0;
    const repo = req.query.repo || null;
    res.json({ success: true, data: getReviews(limit, offset, repo), count: limit });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/repos', (req, res) => {
  try {
    res.json({ success: true, data: getAllRepoSettings() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/repos/:owner/:repo', (req, res) => {
  try {
    const repoFullName = `${req.params.owner}/${req.params.repo}`;
    const settings = getRepoSettings(repoFullName) || {
      repo_full_name: repoFullName,
      strict_mode: 0, ignore_styling: 0, ignore_tests: 0,
      check_security: 1, check_performance: 1, check_bugs: 1,
      min_severity: 'low', is_active: 1
    };
    res.json({ success: true, data: settings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/repos', (req, res) => {
  try {
    const { repo_full_name, strict_mode, ignore_styling, ignore_tests,
      check_security, check_performance, check_bugs, min_severity, is_active } = req.body;
    if (!repo_full_name || !repo_full_name.includes('/')) {
      return res.status(400).json({ success: false, error: 'repo_full_name must be "owner/repo"' });
    }
    upsertRepoSettings(repo_full_name, {
      strict_mode: strict_mode ? 1 : 0,
      ignore_styling: ignore_styling ? 1 : 0,
      ignore_tests: ignore_tests ? 1 : 0,
      check_security: check_security !== false ? 1 : 0,
      check_performance: check_performance !== false ? 1 : 0,
      check_bugs: check_bugs !== false ? 1 : 0,
      min_severity: min_severity || 'low',
      is_active: is_active !== false ? 1 : 0
    });
    res.json({ success: true, data: getRepoSettings(repo_full_name), message: 'Settings saved' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── TEST REVIEW — this is the endpoint the dashboard calls ─────────────────
router.post('/test-review', async (req, res) => {
  console.log('\n[ROUTE] POST /api/test-review called');
  console.log('[ROUTE] Body keys:', Object.keys(req.body));
  console.log('[ROUTE] Diff length:', req.body.diff?.length);

  try {
    const { diff, prTitle, repoName } = req.body;

    if (!diff || diff.trim().length === 0) {
      return res.status(400).json({ success: false, error: 'diff field is required and cannot be empty' });
    }

    const { analyzeCodeWithAI } = require('../ai/codeAnalyzer');

    console.log('[ROUTE] Calling analyzeCodeWithAI...');
    const result = await analyzeCodeWithAI(diff, {
      prTitle: prTitle || 'Test PR',
      repoName: repoName || 'test/repo',
      prAuthor: 'test-user',
      repoSettings: {}
    });

    console.log('[ROUTE] analyzeCodeWithAI returned:', {
      success: result.success,
      issueCount: result.issueCount,
      highestSeverity: result.highestSeverity,
      verdict: result.verdict,
      error: result.error
    });

    if (!result.success) {
      return res.status(500).json({ success: false, error: result.error || 'AI analysis failed' });
    }

    return res.json({ success: true, data: result });

  } catch (err) {
    console.error('[ROUTE] UNCAUGHT ERROR in /api/test-review:');
    console.error(err.message);
    console.error(err.stack);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;