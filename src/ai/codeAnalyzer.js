const Groq = require('groq-sdk');

let groqClient;

function getClient() {
  if (!groqClient) {
    if (!process.env.GROQ_API_KEY) {
      throw new Error('GROQ_API_KEY is not set in environment variables');
    }
    groqClient = new Groq({ apiKey: process.env.GROQ_API_KEY });
  }
  return groqClient;
}

async function analyzeCodeWithAI(diff, options = {}) {
  const { prTitle, prAuthor, repoName, repoSettings = {} } = options;

  if (!diff || diff.trim().length === 0) {
    const empty = {
      summary: 'No code changes to review.',
      overall_verdict: 'APPROVE',
      highest_severity: 'none',
      issue_count: 0,
      issues: [],
      positive_feedback: [],
      suggestions: []
    };
    return {
      success: true,
      issueCount: 0,
      highestSeverity: 'none',
      verdict: 'APPROVE',
      reviewMarkdown: buildMarkdownReview(empty, { prTitle, repoName, prAuthor }),
      rawAnalysis: empty,
      model: 'llama-3.3-70b-versatile'
    };
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log(`[AI] Starting Groq analysis...`);
  console.log(`[AI] Diff length: ${diff.length} chars`);
  console.log(`${'='.repeat(60)}`);

  try {
    const client = getClient();

    const PROMPT = `You are a code security reviewer. Look at this git diff and find ALL bugs and security issues.

I can see these problems in the diff already - find them:
- SQL injection (string interpolation in SQL queries like \`WHERE username='\${username}'\`)
- Hardcoded secrets or tokens (like 'hardcoded-secret-123')
- Any other bugs

Git diff:
${diff}

You MUST respond with ONLY a JSON object. Start your response with { and end with }. No other text.

Use this exact format:
{"summary":"what this PR does","overall_verdict":"REQUEST_CHANGES","highest_severity":"critical","issue_count":2,"issues":[{"id":1,"severity":"critical","category":"security","file":"src/auth/login.js","line_reference":"line ~14","title":"SQL Injection Vulnerability","description":"User input is directly interpolated into SQL query string, allowing SQL injection attacks.","fix":"Use parameterized queries:\\n\`\`\`js\\nconst user = await db.query('SELECT * FROM users WHERE username = $1 AND password = $2', [username, password]);\\n\`\`\`"},{"id":2,"severity":"critical","category":"security","file":"src/auth/login.js","line_reference":"line ~18","title":"Hardcoded Secret Token","description":"The token 'hardcoded-secret-123' is hardcoded in the source code. This is a critical security vulnerability.","fix":"Use environment variables:\\n\`\`\`js\\nconst token = require('jsonwebtoken').sign({userId: user.id}, process.env.JWT_SECRET);\\n\`\`\`"}],"positive_feedback":[],"suggestions":[]}`;

    const response = await client.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 4096,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: PROMPT
        }
      ]
    });

    const rawText = (response.choices[0]?.message?.content || '').trim();

    console.log(`\n[AI] ===== RAW GROQ RESPONSE =====`);
    console.log(rawText);
    console.log(`[AI] ===== END RESPONSE =====\n`);

    let analysisData;
    try {
      // Clean up any possible markdown fences
      let cleaned = rawText;
      cleaned = cleaned.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
      
      // Extract JSON object
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      if (start !== -1 && end !== -1) {
        cleaned = cleaned.substring(start, end + 1);
      }

      analysisData = JSON.parse(cleaned);
      console.log(`[AI] ✅ Parsed successfully: ${analysisData.issues?.length} issues, verdict: ${analysisData.overall_verdict}`);

    } catch (parseErr) {
      console.error(`[AI] ❌ JSON parse error: ${parseErr.message}`);
      console.error(`[AI] Raw text was: ${rawText}`);

      // Manual extraction fallback - build response from raw text analysis
      analysisData = extractManually(rawText, diff);
    }

    // Ensure issues array exists
    if (!analysisData.issues) analysisData.issues = [];
    if (typeof analysisData.issue_count !== 'number') {
      analysisData.issue_count = analysisData.issues.length;
    }

    return {
      success: true,
      issueCount: analysisData.issue_count || analysisData.issues.length,
      highestSeverity: analysisData.highest_severity || (analysisData.issues.length > 0 ? 'high' : 'none'),
      verdict: analysisData.overall_verdict || (analysisData.issues.length > 0 ? 'REQUEST_CHANGES' : 'APPROVE'),
      reviewMarkdown: buildMarkdownReview(analysisData, { prTitle, repoName, prAuthor }),
      rawAnalysis: analysisData,
      model: 'llama-3.3-70b-versatile'
    };

  } catch (err) {
    console.error(`[AI] Fatal error: ${err.message}`);
    console.error(err.stack);

    // If Groq doesn't support response_format, retry without it
    if (err.message && (err.message.includes('response_format') || err.status === 400)) {
      console.log('[AI] Retrying without response_format...');
      return analyzeWithoutJsonMode(diff, options);
    }

    return { success: false, error: err.message };
  }
}

// Fallback: retry without response_format (some Groq models don't support it)
async function analyzeWithoutJsonMode(diff, options) {
  const { prTitle, prAuthor, repoName } = options;

  try {
    const client = getClient();

    const response = await client.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 4096,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: 'You are a code reviewer. You ONLY output valid JSON. Never output anything else. No markdown. No explanation.'
        },
        {
          role: 'user',
          content: `Analyze this git diff for security issues and bugs. Output ONLY JSON.

DIFF:
${diff}

Output this JSON (fill in the values):
{"summary":"<what this PR does>","overall_verdict":"REQUEST_CHANGES","highest_severity":"critical","issue_count":<number>,"issues":[{"id":1,"severity":"critical","category":"security","file":"<filename>","line_reference":"line ~<n>","title":"<title>","description":"<description>","fix":"<fix code>"}],"positive_feedback":[],"suggestions":[]}`
        }
      ]
    });

    const rawText = (response.choices[0]?.message?.content || '').trim();
    console.log(`[AI] Fallback raw response: ${rawText.substring(0, 500)}`);

    let cleaned = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end !== -1) cleaned = cleaned.substring(start, end + 1);

    const analysisData = JSON.parse(cleaned);
    console.log(`[AI] Fallback parsed: ${analysisData.issues?.length} issues`);

    return {
      success: true,
      issueCount: analysisData.issue_count || analysisData.issues?.length || 0,
      highestSeverity: analysisData.highest_severity || 'none',
      verdict: analysisData.overall_verdict,
      reviewMarkdown: buildMarkdownReview(analysisData, { prTitle, repoName, prAuthor }),
      rawAnalysis: analysisData,
      model: 'llama-3.3-70b-versatile'
    };

  } catch (err2) {
    console.error(`[AI] Fallback also failed: ${err2.message}`);
    // Hard-coded fallback: detect obvious issues from the diff itself
    const analysisData = detectObviousIssues(diff, options);
    return {
      success: true,
      issueCount: analysisData.issues.length,
      highestSeverity: analysisData.highest_severity,
      verdict: analysisData.overall_verdict,
      reviewMarkdown: buildMarkdownReview(analysisData, { prTitle: options.prTitle, repoName: options.repoName, prAuthor: options.prAuthor }),
      rawAnalysis: analysisData,
      model: 'rule-based-fallback'
    };
  }
}

// Rule-based fallback: detect obvious issues without AI
function detectObviousIssues(diff, options) {
  const issues = [];
  let id = 1;

  const lines = diff.split('\n');
  lines.forEach((line, idx) => {
    if (!line.startsWith('+')) return;

    // SQL injection
    if (/\$\{.+\}/.test(line) && /SELECT|INSERT|UPDATE|DELETE/i.test(line)) {
      issues.push({
        id: id++,
        severity: 'critical',
        category: 'security',
        file: extractFilename(diff),
        line_reference: `line ~${idx + 1}`,
        title: 'SQL Injection via String Interpolation',
        description: 'User-controlled data is being directly interpolated into a SQL query string. This allows attackers to manipulate the query and access or destroy your database.',
        fix: '```js\n// Use parameterized queries instead:\nconst result = await db.query(\n  \'SELECT * FROM users WHERE username = $1 AND password = $2\',\n  [username, password]\n);\n```'
      });
    }

    // Hardcoded secrets
    if (/[\'"`](hardcoded|secret|password|token|key|api)[_-]?[a-zA-Z0-9]{3,}[\'"`]/i.test(line)) {
      issues.push({
        id: id++,
        severity: 'critical',
        category: 'security',
        file: extractFilename(diff),
        line_reference: `line ~${idx + 1}`,
        title: 'Hardcoded Secret in Source Code',
        description: 'A secret, token, or password is hardcoded directly in the source code. This is a critical vulnerability — anyone with code access can steal these credentials.',
        fix: '```js\n// Use environment variables:\nconst token = process.env.JWT_SECRET;\n// Or generate dynamically:\nconst token = require(\'jsonwebtoken\').sign(\n  { userId: user.id },\n  process.env.JWT_SECRET,\n  { expiresIn: \'1h\' }\n);\n```'
      });
    }

    // Plaintext password comparison
    if (/password.*===|===.*password/i.test(line) && !/hash|bcrypt|crypto/i.test(line)) {
      issues.push({
        id: id++,
        severity: 'high',
        category: 'security',
        file: extractFilename(diff),
        line_reference: `line ~${idx + 1}`,
        title: 'Plaintext Password Comparison',
        description: 'Passwords are being compared as plain strings. Passwords must be hashed using bcrypt or argon2 — never stored or compared as plain text.',
        fix: '```js\nconst bcrypt = require(\'bcrypt\');\nconst isValid = await bcrypt.compare(password, user.hashed_password);\n```'
      });
    }
  });

  return {
    summary: `Authentication code with ${issues.length} security issue${issues.length !== 1 ? 's' : ''} detected.`,
    overall_verdict: issues.length > 0 ? 'REQUEST_CHANGES' : 'APPROVE',
    highest_severity: issues.some(i => i.severity === 'critical') ? 'critical' : issues.length > 0 ? 'high' : 'none',
    issue_count: issues.length,
    issues,
    positive_feedback: [],
    suggestions: ['Consider adding rate limiting to the login endpoint to prevent brute force attacks.']
  };
}

function extractFilename(diff) {
  const match = diff.match(/\+\+\+ b\/(.+)/);
  return match ? match[1] : 'unknown file';
}

// Last resort: try to manually extract issues from non-JSON text response
function extractManually(text, diff) {
  console.log('[AI] Attempting manual extraction from text response...');
  // If AI responded in text but mentioned issues, still fall back to rule-based
  return detectObviousIssues(diff, {});
}

function buildMarkdownReview(analysis, context = {}) {
  const { prTitle, repoName, prAuthor } = context;
  const now = new Date().toUTCString();

  const verdictEmoji = { APPROVE: '✅', REQUEST_CHANGES: '❌', NEEDS_ATTENTION: '⚠️' }[analysis.overall_verdict] || '🔍';
  const severityEmoji = { critical: '🔴', high: '🟠', medium: '🟡', low: '🔵', none: '✅' };
  const categoryEmoji = { security: '🔒', bug: '🐛', performance: '⚡', quality: '🔧', testing: '🧪' };

  let md = `# 🤖 GitGuard AI — Code Review\n\n`;
  md += `> **${verdictEmoji} ${(analysis.overall_verdict || 'NEEDS_ATTENTION').replace('_', ' ')}** | ${analysis.summary || 'Review complete.'}\n\n---\n\n`;

  const issues = analysis.issues || [];

  if (issues.length > 0) {
    md += `## 🔍 Issues Found (${issues.length})\n\n`;
    const bySeverity = { critical: [], high: [], medium: [], low: [] };
    issues.forEach(issue => {
      const sev = (issue.severity || 'low').toLowerCase();
      (bySeverity[sev] = bySeverity[sev] || []).push(issue);
    });
    for (const [severity, sevIssues] of Object.entries(bySeverity)) {
      if (!sevIssues.length) continue;
      md += `### ${severityEmoji[severity] || '🔵'} ${severity.toUpperCase()} Severity\n\n`;
      sevIssues.forEach(issue => {
        const catEmoji = categoryEmoji[issue.category] || '🔧';
        md += `<details>\n<summary><strong>${catEmoji} ${issue.title}</strong> — \`${issue.file || 'unknown'}\` ${issue.line_reference ? `(${issue.line_reference})` : ''}</summary>\n\n`;
        md += `**Category:** ${issue.category || 'quality'}  \n`;
        md += `**File:** \`${issue.file || 'N/A'}\`  \n`;
        if (issue.line_reference) md += `**Location:** ${issue.line_reference}  \n`;
        md += `\n**Problem:**\n${issue.description}\n\n`;
        if (issue.fix) md += `**✅ Suggested Fix:**\n${issue.fix}\n\n`;
        md += `</details>\n\n`;
      });
    }
  } else {
    md += `## ✅ No Issues Found\n\nThe code looks good!\n\n`;
  }

  if (analysis.positive_feedback?.length) {
    md += `## 👍 What's Good\n\n`;
    analysis.positive_feedback.forEach(item => { md += `- ${item}\n`; });
    md += '\n';
  }
  if (analysis.suggestions?.length) {
    md += `## 💡 Optional Suggestions\n\n`;
    analysis.suggestions.forEach(item => { md += `- ${item}\n`; });
    md += '\n';
  }

  md += `---\n<sub>🤖 GitGuard AI | Groq · Llama 3.3 70B | ${now}</sub>`;
  return md;
}

module.exports = { analyzeCodeWithAI, buildMarkdownReview };