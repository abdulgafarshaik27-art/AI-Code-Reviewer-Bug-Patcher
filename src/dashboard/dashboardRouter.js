const express = require('express');
const {
  getReviews,
  getReviewStats,
  getRepoSettings,
  upsertRepoSettings,
  getAllRepoSettings
} = require('../database');

const router = express.Router();

router.get('/stats', (req, res) => {
  try {
    res.json({
      success: true,
      generated_at: new Date().toISOString(),
      data: getReviewStats()
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/reviews', (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 15, 50);
    const offset = parseInt(req.query.offset) || 0;
    const repo = req.query.repo || null;

    const reviews = getReviews(limit, offset, repo).map(r => ({
      ...r,
      created_at_formatted: new Date(r.created_at).toLocaleString(),
      review_status: r.status || 'completed'
    }));

    res.json({ success: true, total_reviews: reviews.length, data: reviews });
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
    const repo = `${req.params.owner}/${req.params.repo}`;
    const settings = getRepoSettings(repo) || {
      repo_full_name: repo,
      strict_mode: 0,
      ignore_styling: 0,
      ignore_tests: 0,
      check_security: 1,
      check_performance: 1,
      check_bugs: 1,
      min_severity: 'low',
      is_active: 1
    };

    res.json({ success: true, data: settings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/repos', (req, res) => {
  try {
    const { repo_full_name } = req.body;

    if (!repo_full_name || !repo_full_name.includes('/')) {
      return res.status(400).json({
        success: false,
        error: 'repo_full_name must be owner/repo'
      });
    }

    upsertRepoSettings(repo_full_name, {
      strict_mode: req.body.strict_mode ? 1 : 0,
      ignore_styling: req.body.ignore_styling ? 1 : 0,
      ignore_tests: req.body.ignore_tests ? 1 : 0,
      check_security: req.body.check_security !== false ? 1 : 0,
      check_performance: req.body.check_performance !== false ? 1 : 0,
      check_bugs: req.body.check_bugs !== false ? 1 : 0,
      min_severity: req.body.min_severity || 'low',
      is_active: req.body.is_active !== false ? 1 : 0
    });

    res.json({
      success: true,
      data: getRepoSettings(repo_full_name),
      message: 'Settings saved'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/test-review', async (req, res) => {
  try {
    const { diff, prTitle, repoName } = req.body;

    if (!diff) {
      return res.status(400).json({
        success: false,
        error: 'diff is required'
      });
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