const { fetchPRDiff } = require('../github/diffFetcher');
const { analyzeCodeWithAI } = require('../ai/codeAnalyzer');
const { postReviewComment } = require('../github/commentPoster');
const { saveReview, getRepoSettings, logWebhookEvent } = require('../database');

/**
 * Main orchestrator: receives PR payload and runs the full review pipeline
 * Week 1: Parse → Week 2: Fetch Diff → Week 3: Analyze + Comment
 */
async function processPullRequest(payload) {
  const startTime = Date.now();
  const pr = payload.pull_request;
  const repo = payload.repository;

  const context = {
    repoOwner: repo.owner.login,
    repoName: repo.name,
    repoFullName: repo.full_name,
    prNumber: pr.number,
    prTitle: pr.title,
    prAuthor: pr.user.login,
    prUrl: pr.html_url,
    headSha: pr.head.sha,
    baseSha: pr.base.sha,
    action: payload.action
  };

  console.log(`\n${'='.repeat(60)}`);
  console.log(`[PROCESSOR] 🚀 Starting GitGuard review pipeline`);
  console.log(`[PROCESSOR] PR #${context.prNumber}: "${context.prTitle}"`);
  console.log(`[PROCESSOR] Repo: ${context.repoFullName} | Author: @${context.prAuthor}`);
  console.log(`${'='.repeat(60)}`);

  // Load repository settings
  const repoSettings = getRepoSettings(context.repoFullName) || {
    strict_mode: false,
    ignore_styling: false,
    ignore_tests: false,
    check_security: true,
    check_performance: true,
    check_bugs: true,
    min_severity: 'low',
    is_active: true
  };

  if (!repoSettings.is_active) {
    console.log(`[PROCESSOR] ⏭️  Reviews disabled for ${context.repoFullName} — skipping`);
    return;
  }

  let reviewData = {
    repo_full_name: context.repoFullName,
    pr_number: context.prNumber,
    pr_title: context.prTitle,
    pr_author: context.prAuthor,
    pr_url: context.prUrl,
    status: 'pending'
  };

  try {
    // ── WEEK 2: Fetch and analyze the diff ──────────────────────────────
    console.log(`\n[PROCESSOR] 📥 Step 1/3: Fetching PR diff...`);
    const diffResult = await fetchPRDiff(context);

    if (!diffResult.success || !diffResult.diff) {
      throw new Error(`Failed to fetch diff: ${diffResult.error}`);
    }

    reviewData.diff_size = diffResult.diff.length;
    reviewData.files_changed = diffResult.filesChanged;

    console.log(`[PROCESSOR] ✅ Diff fetched: ${diffResult.filesChanged} files, ${diffResult.diff.length} chars`);

    // ── WEEK 2 + 3: AI Analysis ──────────────────────────────────────────
    console.log(`\n[PROCESSOR] 🤖 Step 2/3: Running AI code analysis...`);
    const aiResult = await analyzeCodeWithAI(diffResult.diff, {
      prTitle: context.prTitle,
      prAuthor: context.prAuthor,
      repoName: context.repoFullName,
      repoSettings
    });

    if (!aiResult.success) {
      throw new Error(`AI analysis failed: ${aiResult.error}`);
    }

    reviewData.issues_found = aiResult.issueCount;
    reviewData.severity = aiResult.highestSeverity;
    reviewData.ai_model = aiResult.model;

    console.log(`[PROCESSOR] ✅ Analysis complete: ${aiResult.issueCount} issues found (severity: ${aiResult.highestSeverity})`);

    // ── WEEK 3: Post Review Comment ───────────────────────────────────────
    console.log(`\n[PROCESSOR] 💬 Step 3/3: Posting review comment to GitHub...`);
    const commentResult = await postReviewComment(context, aiResult.reviewMarkdown, aiResult.highestSeverity);

    if (!commentResult.success) {
      console.error(`[PROCESSOR] ⚠️  Failed to post comment: ${commentResult.error}`);
    } else {
      console.log(`[PROCESSOR] ✅ Review posted: ${commentResult.commentUrl}`);
    }

    reviewData.review_comment = aiResult.reviewMarkdown;
    reviewData.status = 'completed';

  } catch (err) {
    console.error(`[PROCESSOR] ❌ Pipeline error:`, err.message);
    reviewData.status = 'failed';
    reviewData.review_comment = `Error: ${err.message}`;
  } finally {
    const elapsed = Date.now() - startTime;
    reviewData.processing_time_ms = elapsed;
    const reviewId = saveReview(reviewData);
    console.log(`\n[PROCESSOR] 🏁 Pipeline finished in ${elapsed}ms | Review ID: ${reviewId}`);
    console.log(`${'='.repeat(60)}\n`);
  }
}

module.exports = { processPullRequest };


