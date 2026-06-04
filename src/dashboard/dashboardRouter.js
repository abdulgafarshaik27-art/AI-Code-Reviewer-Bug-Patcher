const express = require('express');
const {
  getReviews,
  getReviewStats,
  getRepoSettings,
  upsertRepoSettings,
  getAllRepoSettings
} = require('../database');

const router = express.Router();

/**
 * GET /api/stats — Dashboard statistics
 */
router.get('/stats', (req, res) => {
  try {
    const stats = getReviewStats();

    res.json({
      success: true,
      generated_at: new Date().toISOString(),
      data: stats
    });

  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Unable to fetch stats',
      error: err.message
    });
  }
});

/**
 * GET /api/reviews — Paginated review history
 */
router.get('/reviews', (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 15, 50);
    const offset = parseInt(req.query.offset) || 0;
    const repo = req.query.repo || null;

    let reviews = getReviews(limit, offset, repo);

    reviews = reviews.map(r => ({
      ...r,
      created_at_formatted: new Date(r.created_at).toLocaleString(),
      review_status: r.status || 'completed'
    }));

    res.json({
      success: true,
      total_reviews: reviews.length,
      data: reviews
    });

  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});




/**
 * GET /api/repos — All repository settings
 */
router.get('/repos', (req, res) => {
  try {
    const repos = getAllRepoSettings();
    res.json({ success: true, data: repos });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/repos/:owner/:repo — Get settings for a specific repo
 */
router.get('/repos/:owner/:repo', (req, res) => {
  try {
    const repoFullName = `${req.params.owner}/${req.params.repo}`;
    const settings = getRepoSettings(repoFullName);

    if (!settings) {
      return res.json({
        success: true,
        data: {
          repo_full_name: repoFullName,
          strict_mode: 0,
          ignore_styling: 0,
          ignore_tests: 0,
          check_security: 1,
          check_performance: 1,
          check_bugs: 1,
          min_severity: 'low',
          is_active: 1
        }
      });
    }

    res.json({ success: true, data: settings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/repos — Create or update repository settings
 */
router.post('/repos', (req, res) => {
  try {
    const {
      repo_full_name,
      strict_mode, ignore_styling, ignore_tests,
      check_security, check_performance, check_bugs,
      min_severity, is_active
    } = req.body;

    if (!repo_full_name || !repo_full_name.includes('/')) {
      return res.status(400).json({
        success: false,
        error: 'repo_full_name is required in format "owner/repo"'
      });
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

    const updated = getRepoSettings(repo_full_name);
    res.json({ success: true, data: updated, message: 'Settings saved' });

  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/test-review — Manually trigger a simulated review (dev/testing)
 */
router.post('/test-review', async (req, res) => {
  try {
    const { diff, prTitle, repoName } = req.body;

    if (!diff) {
      return res.status(400).json({ success: false, error: 'diff is required' });
    }

    const { analyzeCodeWithAI } = require('../ai/codeAnalyzer');

    const result = await analyzeCodeWithAI(diff, {
      prTitle: prTitle || 'Test PR',
      repoName: repoName || 'test/repo',
      prAuthor: 'test-user',
      repoSettings: {}
    });

    res.json({ success: true, data: result });

  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;

