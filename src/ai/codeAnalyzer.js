const Anthropic = require('@anthropic-ai/sdk');     

let anthropicClient;

function getClient() {
  if (!anthropicClient) {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new Error('ANTHROPIC_API_KEY is not set in environment variables');
    }
    anthropicClient = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }
  return anthropicClient;
}

/**
 * Build the system prompt based on repository settings
 */
function buildSystemPrompt(repoSettings) {
  const rules = [];

  if (repoSettings.check_bugs !== false) {
    rules.push('- **Bugs & Logic Errors**: Off-by-one errors, null/undefined dereferences, incorrect conditionals, infinite loops, unhandled edge cases');
  }
  if (repoSettings.check_security !== false) {
    rules.push('- **Security Vulnerabilities**: SQL injection, XSS, CSRF, insecure dependencies, hardcoded secrets, improper input validation, path traversal, authentication bypasses');
  }
  if (repoSettings.check_performance !== false) {
    rules.push('- **Performance Issues**: N+1 queries, unnecessary re-renders, memory leaks, blocking operations, inefficient algorithms (O(n²) when O(n) possible)');
  }
  if (!repoSettings.ignore_styling) {
    rules.push('- **Code Quality**: Dead code, overly complex functions, missing error handling, poor naming conventions');
  }
  if (!repoSettings.ignore_tests) {
    rules.push('- **Testing Gaps**: Missing tests for critical paths, untested edge cases');
  }

  const strictNote = repoSettings.strict_mode
    ? '\n**STRICT MODE ENABLED**: Flag ALL issues regardless of severity, including minor style issues and best-practice deviations.'
    : '\n**STANDARD MODE**: Focus on impactful issues. Skip trivial style nits.';

  return `You are GitGuard AI, an expert code reviewer. Your purpose is to analyze git diffs and provide actionable, precise code review feedback.

## What to Check
${rules.join('\n')}
${strictNote}

## Response Format
You MUST respond with valid JSON in this exact structure:
{
  "summary": "One sentence overview of the PR changes",
  "overall_verdict": "APPROVE | REQUEST_CHANGES | NEEDS_ATTENTION",
  "highest_severity": "critical | high | medium | low | none",
  "issue_count": <number>,
  "issues": [
    {
      "id": 1,
      "severity": "critical | high | medium | low",
      "category": "security | bug | performance | quality | testing",
      "file": "path/to/file.js",
      "line_reference": "line ~42 or lines ~10-15",
      "title": "Short issue title",
      "description": "Clear explanation of the problem and why it's an issue",
      "fix": "Exact corrected code block in markdown format"
    }
  ],
  "positive_feedback": ["What was done well (be specific)"],
  "suggestions": ["Optional improvements that aren't blocking"]
}

## Rules
- Only report real issues with specific evidence from the diff
- For each issue, provide a concrete corrected code block with markdown syntax highlighting
- If no issues found, return empty issues array with verdict "APPROVE"
- Do NOT invent issues that aren't clearly present in the diff
- JSON only — no preamble, no markdown fences around the outer JSON`;
}

/**
 * Main AI analysis function
 * Takes the cleaned diff and returns structured review data
 */
async function analyzeCodeWithAI(diff, options = {}) {
  const { prTitle, prAuthor, repoName, repoSettings = {} } = options;

  if (!diff || diff.trim().length === 0) {
    return {
      success: true,
      issueCount: 0,
      highestSeverity: 'none',
      reviewMarkdown: buildMarkdownReview({ overall_verdict: 'APPROVE', issue_count: 0, issues: [], summary: 'No code changes to review.' }, { prTitle, repoName }),
      model: 'claude-sonnet-4-20250514'
    };
  }

  console.log(`[AI] Sending diff to Claude for analysis (${diff.length} chars)...`);

  try {
    const client = getClient();

    const userPrompt = `Please review this Pull Request diff.

**PR Title**: ${prTitle || 'Untitled PR'}
**Repository**: ${repoName || 'Unknown'}
**Author**: @${prAuthor || 'unknown'}

## Diff to Review:
${diff}

Analyze this diff carefully and return your findings as JSON per the format specified.`;

    const response = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 4096,
      system: buildSystemPrompt(repoSettings),
      messages: [{ role: 'user', content: userPrompt }]
    });

    const rawText = response.content[0]?.text || '';

    // Parse JSON response
    let analysisData;
    try {
      // Strip any accidental markdown fences
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
      analysisData = JSON.parse(cleaned);
    } catch (parseErr) {
      console.error('[AI] ❌ Failed to parse JSON response:', parseErr.message);
      console.error('[AI] Raw response snippet:', rawText.substring(0, 500));
      // Fallback: create a minimal valid response
      analysisData = {
        summary: 'Review completed but response parsing failed.',
        overall_verdict: 'NEEDS_ATTENTION',
        highest_severity: 'low',
        issue_count: 0,
        issues: [],
        positive_feedback: [],
        suggestions: [`Raw AI response: ${rawText.substring(0, 200)}...`]
      };
    }

    const reviewMarkdown = buildMarkdownReview(analysisData, { prTitle, repoName, prAuthor });

    console.log(`[AI] ✅ Analysis complete:`);
    console.log(`[AI]   Verdict: ${analysisData.overall_verdict}`);
    console.log(`[AI]   Issues: ${analysisData.issue_count || analysisData.issues?.length || 0}`);
    console.log(`[AI]   Severity: ${analysisData.highest_severity}`);

    return {
      success: true,
      issueCount: analysisData.issue_count || analysisData.issues?.length || 0,
      highestSeverity: analysisData.highest_severity || 'none',
      verdict: analysisData.overall_verdict,
      reviewMarkdown,
      rawAnalysis: analysisData,
      model: 'claude-sonnet-4-20250514'
    };

  } catch (err) {
    console.error('[AI] ❌ API error:', err.message);

    if (err.status === 401) return { success: false, error: 'Invalid Anthropic API key' };
    if (err.status === 429) return { success: false, error: 'Rate limit exceeded — please retry' };
    if (err.status === 529) return { success: false, error: 'Claude API overloaded — please retry' };

    return { success: false, error: err.message };
  }
}

/**
 * Convert structured JSON analysis into GitHub-flavored Markdown
 */
function buildMarkdownReview(analysis, context = {}) {
  const { prTitle, repoName, prAuthor } = context;
  const now = new Date().toUTCString();

  const verdictEmoji = {
    'APPROVE': '✅',
    'REQUEST_CHANGES': '❌',
    'NEEDS_ATTENTION': '⚠️'
  }[analysis.overall_verdict] || '🔍';

  const severityEmoji = {
    'critical': '🔴',
    'high': '🟠',
    'medium': '🟡',
    'low': '🔵',
    'none': '✅'
  };

  const categoryEmoji = {
    'security': '🔒',
    'bug': '🐛',
    'performance': '⚡',
    'quality': '🔧',
    'testing': '🧪'
  };

  let md = `# 🤖 GitGuard AI — Code Review

> **${verdictEmoji} ${analysis.overall_verdict?.replace('_', ' ')}** | ${analysis.summary || 'Review complete.'}

---

`;

  // Issues section
  if (analysis.issues && analysis.issues.length > 0) {
    md += `## 🔍 Issues Found (${analysis.issues.length})\n\n`;

    // Group by severity
    const bySeverity = { critical: [], high: [], medium: [], low: [] };
    analysis.issues.forEach(issue => {
      const sev = issue.severity?.toLowerCase() || 'low';
      if (bySeverity[sev]) bySeverity[sev].push(issue);
      else bySeverity.low.push(issue);
    });

    for (const [severity, issues] of Object.entries(bySeverity)) {
      if (issues.length === 0) continue;
      const emoji = severityEmoji[severity] || '🔵';
      md += `### ${emoji} ${severity.toUpperCase()} Severity\n\n`;

      issues.forEach((issue, idx) => {
        const catEmoji = categoryEmoji[issue.category] || '🔧';
        md += `<details>\n<summary><strong>${catEmoji} ${issue.title}</strong> — <code>${issue.file || 'unknown'}</code> ${issue.line_reference ? `(${issue.line_reference})` : ''}</summary>\n\n`;
        md += `**Category:** ${issue.category || 'quality'}  \n`;
        md += `**File:** \`${issue.file || 'N/A'}\`  \n`;
        if (issue.line_reference) md += `**Location:** ${issue.line_reference}  \n`;
        md += `\n**Problem:**\n${issue.description}\n\n`;

        if (issue.fix) {
          md += `**✅ Suggested Fix:**\n${issue.fix}\n\n`;
        }

        md += `</details>\n\n`;
      });
    }
  } else {
    md += `## ✅ No Issues Found\n\nThe code looks good! No bugs, security vulnerabilities, or performance issues detected.\n\n`;
  }

  // Positive feedback
  if (analysis.positive_feedback && analysis.positive_feedback.length > 0) {
    md += `## 👍 What's Good\n\n`;
    analysis.positive_feedback.forEach(item => {
      md += `- ${item}\n`;
    });
    md += '\n';
  }

  // Suggestions
  if (analysis.suggestions && analysis.suggestions.length > 0) {
    md += `## 💡 Optional Suggestions\n\n`;
    analysis.suggestions.forEach(item => {
      md += `- ${item}\n`;
    });
    md += '\n';
  }

  // Footer
  md += `---\n`;
  md += `<sub>🤖 GitGuard AI | Powered by Claude | ${now}</sub>`;

  return md;
}

module.exports = { analyzeCodeWithAI, buildMarkdownReview };
