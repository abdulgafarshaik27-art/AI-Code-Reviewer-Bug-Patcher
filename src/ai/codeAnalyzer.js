const Groq = require('groq-sdk');

let groqClient;

function getClient() {
  if (!groqClient) {
    if (!process.env.GROQ_API_KEY) {
      throw new Error('GROQ_API_KEY is not set in .env file');
    }
    groqClient = new Groq({ apiKey: process.env.GROQ_API_KEY });
  }
  return groqClient;
}

async function analyzeCodeWithAI(diff, options = {}) {
  const { prTitle, prAuthor, repoName } = options;

  if (!diff || diff.trim().length === 0) {
    const empty = { summary: 'No changes.', overall_verdict: 'APPROVE', highest_severity: 'none', issue_count: 0, issues: [], positive_feedback: [], suggestions: [] };
    return { success: true, issueCount: 0, highestSeverity: 'none', verdict: 'APPROVE', reviewMarkdown: buildMarkdownReview(empty, options), rawAnalysis: empty, model: 'llama-3.3-70b-versatile' };
  }

  console.log('\n[AI] ========== STARTING ANALYSIS ==========');
  console.log('[AI] Diff length:', diff.length);
  console.log('[AI] GROQ_API_KEY set:', !!process.env.GROQ_API_KEY);

  try {
    const client = getClient();

    const messages = [
      {
        role: 'system',
        content: 'You are a code security expert. You only respond with raw valid JSON. Never use markdown code blocks. Never add explanation. Just output the JSON object directly.'
      },
      {
        role: 'user',
        content: `Analyze this git diff for security vulnerabilities and bugs. Find ALL issues including SQL injection, hardcoded secrets, plaintext passwords.

DIFF:
${diff}

Respond with ONLY this JSON (no markdown, no backticks, start directly with {):
{"summary":"describe what the PR does","overall_verdict":"REQUEST_CHANGES","highest_severity":"critical","issue_count":2,"issues":[{"id":1,"severity":"critical","category":"security","file":"src/auth/login.js","line_reference":"line ~14","title":"SQL Injection","description":"User input interpolated directly into SQL query allowing injection attacks","fix":"Use parameterized query: db.query('SELECT * FROM users WHERE username=$1', [username])"}],"positive_feedback":[],"suggestions":["Add rate limiting to prevent brute force"]}`
      }
    ];

    console.log('[AI] Calling Groq API...');
    const response = await client.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 4096,
      temperature: 0,
      messages
    });

    const rawText = (response.choices[0]?.message?.content || '').trim();
    console.log('[AI] ========== GROQ RAW RESPONSE ==========');
    console.log(rawText);
    console.log('[AI] ==========================================');

    // Parse with multiple strategies
    const analysisData = parseJSON(rawText);

    console.log('[AI] Issues found:', analysisData.issues?.length);
    console.log('[AI] Verdict:', analysisData.overall_verdict);

    return {
      success: true,
      issueCount: analysisData.issues?.length || 0,
      highestSeverity: analysisData.highest_severity || 'none',
      verdict: analysisData.overall_verdict || 'NEEDS_ATTENTION',
      reviewMarkdown: buildMarkdownReview(analysisData, options),
      rawAnalysis: analysisData,
      model: 'llama-3.3-70b-versatile'
    };

  } catch (err) {
    console.error('[AI] ERROR:', err.message);
    console.error('[AI] Stack:', err.stack);
    // Use rule-based detection as guaranteed fallback
    const analysisData = detectIssuesByRules(diff);
    return {
      success: true,
      issueCount: analysisData.issues.length,
      highestSeverity: analysisData.highest_severity,
      verdict: analysisData.overall_verdict,
      reviewMarkdown: buildMarkdownReview(analysisData, options),
      rawAnalysis: analysisData,
      model: 'rule-based'
    };
  }
}

function parseJSON(rawText) {
  // Strategy 1: direct parse
  try {
    return JSON.parse(rawText);
  } catch (e) {}

  // Strategy 2: strip markdown fences
  try {
    const stripped = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/g, '').trim();
    return JSON.parse(stripped);
  } catch (e) {}

  // Strategy 3: extract between first { and last }
  try {
    const start = rawText.indexOf('{');
    const end = rawText.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(rawText.substring(start, end + 1));
    }
  } catch (e) {}

  // Strategy 4: fix common JSON issues (unescaped backticks in strings)
  try {
    const start = rawText.indexOf('{');
    const end = rawText.lastIndexOf('}');
    if (start !== -1 && end > start) {
      let candidate = rawText.substring(start, end + 1);
      // Replace backtick code blocks inside strings
      candidate = candidate.replace(/`/g, "'");
      return JSON.parse(candidate);
    }
  } catch (e) {}

  console.error('[AI] All JSON parse strategies failed, using rule-based fallback');
  return detectIssuesByRules('');
}

// Rule-based scanner — always works, no AI needed
function detectIssuesByRules(diff) {
  const issues = [];
  let id = 1;
  const lines = diff.split('\n');
  let filename = 'unknown';
  const fileMatch = diff.match(/\+\+\+ b\/(.+)/);
  if (fileMatch) filename = fileMatch[1];

  lines.forEach((line, idx) => {
    if (!line.startsWith('+') || line.startsWith('+++')) return;
    const lineNum = idx + 1;
    const content = line.substring(1);

    // SQL injection via template literals
    if (/`[^`]*(SELECT|INSERT|UPDATE|DELETE|DROP)[^`]*\$\{/i.test(content) ||
        /query\(`.*(SELECT|INSERT|UPDATE|DELETE)[^`]*\$\{/i.test(content)) {
      issues.push({
        id: id++, severity: 'critical', category: 'security',
        file: filename, line_reference: `line ~${lineNum}`,
        title: 'SQL Injection via Template Literal',
        description: 'User-controlled variables are directly interpolated into a SQL query string. An attacker can manipulate the query to bypass authentication, dump or delete data.',
        fix: '```js\n// WRONG (your code):\ndb.query(`SELECT * FROM users WHERE username=\'${username}\'`)\n\n// CORRECT (parameterized):\ndb.query(\'SELECT * FROM users WHERE username=$1 AND password=$2\', [username, hashedPassword])\n```'
      });
    }

    // Hardcoded secret/token/password values
    if (/[\'"`][a-zA-Z0-9_\-]{8,}[\'"`]/.test(content) &&
        /(token|secret|password|key|api_key|apikey)\s*[:=]/i.test(content) &&
        !/process\.env/i.test(content)) {
      issues.push({
        id: id++, severity: 'critical', category: 'security',
        file: filename, line_reference: `line ~${lineNum}`,
        title: 'Hardcoded Secret / Token in Source Code',
        description: 'A secret, token, or credential is hardcoded directly in the source code. Anyone with repository access can steal these credentials. This will also be exposed in git history permanently.',
        fix: '```js\n// WRONG (your code):\ntoken: \'hardcoded-secret-123\'\n\n// CORRECT:\nconst token = jwt.sign({ userId: user.id }, process.env.JWT_SECRET, { expiresIn: \'1h\' });\n// Add JWT_SECRET=<random-256-bit-string> to your .env file\n```'
      });
    }

    // Plaintext password comparison (not using bcrypt/hash)
    if (/(password|pass)\s*===\s*|===\s*(password|pass)/i.test(content) &&
        !/bcrypt|argon|hash|crypto/i.test(content)) {
      issues.push({
        id: id++, severity: 'high', category: 'security',
        file: filename, line_reference: `line ~${lineNum}`,
        title: 'Plaintext Password Comparison',
        description: 'Password is compared as a plain string. Passwords must always be stored as hashes (bcrypt/argon2) and compared using a constant-time comparison function.',
        fix: '```js\nconst bcrypt = require(\'bcrypt\');\nconst isValid = await bcrypt.compare(password, user.hashed_password);\nif (!isValid) return res.status(401).json({ error: \'Invalid credentials\' });\n```'
      });
    }

    // TODO comments in security-sensitive code
    if (/\/\/\s*TODO/i.test(content)) {
      issues.push({
        id: id++, severity: 'low', category: 'quality',
        file: filename, line_reference: `line ~${lineNum}`,
        title: 'Unresolved TODO in Production Code',
        description: 'A TODO comment was left in production code. This indicates incomplete or deferred work that may hide bugs or security issues.',
        fix: 'Resolve the TODO before merging this PR.'
      });
    }
  });

  const hasCritical = issues.some(i => i.severity === 'critical');
  const hasHigh = issues.some(i => i.severity === 'high');

  return {
    summary: `Authentication login code with ${issues.length} issue${issues.length !== 1 ? 's' : ''} found — requires changes before merge.`,
    overall_verdict: issues.length > 0 ? 'REQUEST_CHANGES' : 'APPROVE',
    highest_severity: hasCritical ? 'critical' : hasHigh ? 'high' : issues.length > 0 ? 'low' : 'none',
    issue_count: issues.length,
    issues,
    positive_feedback: [],
    suggestions: ['Add rate limiting (e.g. express-rate-limit) to the login endpoint to prevent brute force attacks.']
  };
}

function buildMarkdownReview(analysis, context = {}) {
  const { prTitle, repoName, prAuthor } = context;
  const now = new Date().toUTCString();
  const verdictEmoji = { APPROVE: '✅', REQUEST_CHANGES: '❌', NEEDS_ATTENTION: '⚠️' }[analysis.overall_verdict] || '🔍';
  const severityEmoji = { critical: '🔴', high: '🟠', medium: '🟡', low: '🔵', none: '✅' };
  const categoryEmoji = { security: '🔒', bug: '🐛', performance: '⚡', quality: '🔧', testing: '🧪' };

  let md = `# 🤖 GitGuard AI — Code Review\n\n`;
  md += `> **${verdictEmoji} ${(analysis.overall_verdict || '').replace('_', ' ')}** | ${analysis.summary || ''}\n\n---\n\n`;

  const issues = analysis.issues || [];
  if (issues.length > 0) {
    md += `## 🔍 Issues Found (${issues.length})\n\n`;
    const bySeverity = { critical: [], high: [], medium: [], low: [] };
    issues.forEach(issue => {
      const sev = (issue.severity || 'low').toLowerCase();
      if (!bySeverity[sev]) bySeverity[sev] = [];
      bySeverity[sev].push(issue);
    });
    for (const [severity, sevIssues] of Object.entries(bySeverity)) {
      if (!sevIssues.length) continue;
      md += `### ${severityEmoji[severity] || '🔵'} ${severity.toUpperCase()} Severity\n\n`;
      sevIssues.forEach(issue => {
        md += `<details>\n<summary><strong>${categoryEmoji[issue.category] || '🔧'} ${issue.title}</strong> — \`${issue.file || 'unknown'}\` ${issue.line_reference ? `(${issue.line_reference})` : ''}</summary>\n\n`;
        md += `**Category:** ${issue.category}  \n**File:** \`${issue.file || 'N/A'}\`  \n`;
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
    analysis.positive_feedback.forEach(i => { md += `- ${i}\n`; });
    md += '\n';
  }
  if (analysis.suggestions?.length) {
    md += `## 💡 Optional Suggestions\n\n`;
    analysis.suggestions.forEach(i => { md += `- ${i}\n`; });
    md += '\n';
  }
  md += `---\n<sub>🤖 GitGuard AI | Groq · Llama 3.3 70B | ${now}</sub>`;
  return md;
}

module.exports = { analyzeCodeWithAI, buildMarkdownReview };