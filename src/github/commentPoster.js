const { Octokit } = require('@octokit/rest');

let octokit;

function getOctokit() {
  if (!octokit) {
    if (!process.env.GITHUB_TOKEN) {
      throw new Error('GITHUB_TOKEN is not set in environment variables');
    }
    octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
  }
  return octokit;
}

/**
 * Post a review comment to a GitHub Pull Request
 * Uses the Reviews API for a proper "Review" (not just a plain comment)
 */
async function postReviewComment(context, reviewMarkdown, severity = 'none') {
  const { repoOwner, repoName, prNumber, headSha } = context;

  // Determine review event type based on severity
  const reviewEvent = getReviewEvent(severity);

  console.log(`[COMMENT] Posting ${reviewEvent} review to ${repoOwner}/${repoName}#${prNumber}`);

  try {
    const client = getOctokit();

    // Post as a formal PR Review
    const { data: review } = await client.pulls.createReview({
      owner: repoOwner,
      repo: repoName,
      pull_number: prNumber,
      commit_id: headSha,
      body: reviewMarkdown,
      event: reviewEvent
    });

    console.log(`[COMMENT] ✅ Review posted: ${review.html_url}`);

    return {
      success: true,
      reviewId: review.id,
      commentUrl: review.html_url,
      state: review.state
    };

  } catch (err) {
    console.error('[COMMENT] ❌ Error posting review:', err.message);

    // Fallback: try posting as a regular issue comment
    if (err.status === 422 || err.status === 403) {
      console.log('[COMMENT] Falling back to issue comment...');
      return await postIssueComment(context, reviewMarkdown);
    }

    return { success: false, error: err.message };
  }
}

/**
 * Fallback: post as a regular PR comment (issue comment)
 */
async function postIssueComment(context, reviewMarkdown) {
  const { repoOwner, repoName, prNumber } = context;

  try {
    const client = getOctokit();

    const { data: comment } = await client.issues.createComment({
      owner: repoOwner,
      repo: repoName,
      issue_number: prNumber,
      body: reviewMarkdown
    });

    console.log(`[COMMENT] ✅ Issue comment posted: ${comment.html_url}`);

    return {
      success: true,
      commentId: comment.id,
      commentUrl: comment.html_url
    };

  } catch (err) {
    console.error('[COMMENT] ❌ Fallback comment also failed:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Map severity to GitHub review event type
 */
function getReviewEvent(severity) {
  switch (severity?.toLowerCase()) {
    case 'critical':
    case 'high':
      return 'REQUEST_CHANGES';
    case 'medium':
      return 'REQUEST_CHANGES';
    case 'low':
      return 'COMMENT';
    case 'none':
    default:
      return 'APPROVE';
  }
}

/**
 * Delete all existing GitGuard bot comments (for re-review cleanup)
 */
async function deleteExistingBotComments(context) {
  const { repoOwner, repoName, prNumber } = context;

  try {
    const client = getOctokit();
    const { data: comments } = await client.issues.listComments({
      owner: repoOwner,
      repo: repoName,
      issue_number: prNumber
    });

    const botComments = comments.filter(c =>
      c.body.includes('🤖 GitGuard AI') &&
      c.user.type === 'Bot'
    );

    for (const comment of botComments) {
      await client.issues.deleteComment({
        owner: repoOwner,
        repo: repoName,
        comment_id: comment.id
      });
      console.log(`[COMMENT] 🗑️  Deleted old bot comment #${comment.id}`);
    }

  } catch (err) {
    console.warn('[COMMENT] Could not clean up old comments:', err.message);
  }
}

module.exports = { postReviewComment, postIssueComment };
