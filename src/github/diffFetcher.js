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
 * Fetch the raw diff of a Pull Request using Octokit
 * Returns cleaned diff ready for AI analysis
 */
async function fetchPRDiff(context) {
  const { repoOwner, repoName, prNumber } = context;

  console.log(`[DIFF] Fetching diff for ${repoOwner}/${repoName}#${prNumber}`);

  try {
    const client = getOctokit();

    // Fetch PR files (gives us file-level diffs)
    const { data: files } = await client.pulls.listFiles({
      owner: repoOwner,
      repo: repoName,
      pull_number: prNumber,
      per_page: 100
    });

    if (!files || files.length === 0) {
      return {
        success: true,
        diff: '',
        filesChanged: 0,
        message: 'No files changed in this PR'
      };
    }

    // Build a clean, focused diff
    const processedDiff = buildCleanDiff(files);

    console.log(`[DIFF] ✅ Processed ${files.length} files`);
    console.log(`[DIFF] Diff summary: ${processedDiff.addedLines} added, ${processedDiff.removedLines} removed`);

    return {
      success: true,
      diff: processedDiff.content,
      filesChanged: files.length,
      addedLines: processedDiff.addedLines,
      removedLines: processedDiff.removedLines,
      fileNames: files.map(f => f.filename)
    };

  } catch (err) {
    console.error('[DIFF] ❌ Error fetching diff:', err.message);

    // Handle common errors gracefully
    if (err.status === 401) {
      return { success: false, error: 'GitHub token is invalid or expired' };
    }
    if (err.status === 403) {
      return { success: false, error: 'Insufficient permissions to read this repository' };
    }
    if (err.status === 404) {
      return { success: false, error: `PR #${prNumber} not found in ${repoOwner}/${repoName}` };
    }

    return { success: false, error: err.message };
  }
}

/**
 * Build a clean, token-efficient diff from PR files
 * - Skips binary files and lock files
 * - Limits context to changed lines (+/-) only
 * - Truncates very large diffs to avoid token limits
 */
function buildCleanDiff(files) {
  const MAX_DIFF_CHARS = 80000; // ~20k tokens, safe for Claude
  const SKIP_PATTERNS = [
    /\.lock$/, /package-lock\.json$/, /yarn\.lock$/, /\.min\.js$/,
    /\.min\.css$/, /\.map$/, /dist\//, /build\//,
    /\.png$/, /\.jpg$/, /\.jpeg$/, /\.gif$/, /\.svg$/, /\.ico$/,
    /\.woff/, /\.ttf$/, /\.eot$/
  ];

  let content = '';
  let addedLines = 0;
  let removedLines = 0;
  let skippedFiles = [];

  for (const file of files) {
    // Skip binary/uninteresting files
    if (SKIP_PATTERNS.some(p => p.test(file.filename))) {
      skippedFiles.push(file.filename);
      continue;
    }

    // Skip deleted files (nothing to review)
    if (file.status === 'removed') {
      content += `\n--- DELETED FILE: ${file.filename} ---\n`;
      continue;
    }

    const patch = file.patch;
    if (!patch) {
      content += `\n--- NO DIFF AVAILABLE: ${file.filename} (${file.status}) ---\n`;
      continue;
    }

    // Count lines
    const lines = patch.split('\n');
    lines.forEach(line => {
      if (line.startsWith('+') && !line.startsWith('+++')) addedLines++;
      if (line.startsWith('-') && !line.startsWith('---')) removedLines++;
    });

    content += `\n${'─'.repeat(50)}\n`;
    content += `FILE: ${file.filename} [${file.status}] (+${file.additions} -${file.deletions})\n`;
    content += `${'─'.repeat(50)}\n`;
    content += patch + '\n';

    // Check if we're approaching token limit
    if (content.length > MAX_DIFF_CHARS) {
      content += `\n[GitGuard: Diff truncated at ${MAX_DIFF_CHARS} chars to fit context window]\n`;
      break;
    }
  }

  if (skippedFiles.length > 0) {
    content += `\n[GitGuard: Skipped ${skippedFiles.length} binary/generated files: ${skippedFiles.slice(0, 5).join(', ')}${skippedFiles.length > 5 ? '...' : ''}]\n`;
  }

  return { content: content.trim(), addedLines, removedLines };
}

module.exports = { fetchPRDiff };
