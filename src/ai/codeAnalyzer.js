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

// Trim diff to fit within Groq free tier (max ~8000 chars to be safe)
function trimDiff(diff, maxChars = 6000) {
  if (diff.length <= maxChars) return diff;
  const lines = diff.split('\n');
  const result = [];
  let total = 0;
  for (const line of lines) {
    if (total + line.length > maxChars) break;
    result.push(line);
    total += line.length;
  }
  result.push('\n[GitGuard: Diff trimmed to fit token limit]');
  return result.join('\n');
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
      reviewMarkdown: buildMarkdownReview(empty, options),
      rawAnalysis: empty,
      model: 'rule-based'
    };
  }

  // Always trim diff to avoid token limit errors
  const trimmedDiff = trimDiff(diff);

  console.log(`\n[AI] ========== STARTING ANALYSIS ==========`);
  console.log(`[AI] Original diff: ${diff.length} chars`);
  console.log(`[AI] Trimmed diff:  ${trimmedDiff.length} chars`);
  console.log(`[AI] GROQ_API_KEY set: ${!!process.env.GROQ_API_KEY}`);

  // Always run rule-based first — guaranteed results
  const ruleBasedResult = detectIssuesByRules(trimmedDiff);
  console.log(`[AI] Rule-based found: ${ruleBasedResult.issues.length} issues`);

  // Then try AI for deeper analysis
  try {
    const client = getClient();

    const systemPrompt = `You are a senior code security reviewer. Analyze git diffs for bugs and security vulnerabilities.

IMPORTANT RULES:
- You MUST output ONLY a valid JSON object
- Do NOT add any text before or after the JSON
- Do NOT use markdown code fences
- Start your response directly with {

Look for these issues:
- SQL Injection: string interpolation in SQL queries like \`WHERE id=\${userId}\`
- Hardcoded secrets: passwords, tokens, API keys hardcoded in code
- Plaintext passwords: comparing or storing passwords without hashing
- XSS vulnerabilities
- Missing input validation
- Insecure dependencies
- Logic errors and bugs`;

    const userPrompt = `Analyze this git diff and find ALL security issues and bugs.

PR: ${prTitle || 'Code Review'}
Repo: ${repoName || 'unknown'}

DIFF:
${trimmedDiff}

Return ONLY this JSON structure with no other text:
{
  "summary": "one sentence describing what this PR does",
  "overall_verdict": "APPROVE or REQUEST_CHANGES or NEEDS_ATTENTION",
  "highest_severity": "critical or high or medium or low or none",
  "issue_count": 0,
  "issues": [
    {
      "id": 1,
      "severity": "critical or high or medium or low",
      "category": "security or bug or performance or quality",
      "file": "filename.js",
      "line_reference": "line ~10",
      "title": "Short title of the issue",
      "description": "Clear explanation of why this is a problem",
      "fix": "const safe = db.query('SELECT * FROM users WHERE id=$1', [userId]);"
    }
  ],
  "positive_feedback": ["what was done well"],
  "suggestions": ["optional improvements"]
}`;

    console.log(`[AI] Calling Groq API...`);

    const response = await client.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 2048,
      temperature: 0,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    });

    const rawText = (response.choices[0]?.message?.content || '').trim();
    console.log(`[AI] ===== GROQ RESPONSE =====`);
    console.log(rawText.substring(0, 500));
    console.log(`[AI] ===========================`);

    // Parse JSON
    const aiResult = parseJSON(rawText);

    if (aiResult && aiResult.issues) {
      // Merge AI results with rule-based — combine unique issues
      const allIssues = mergeIssues(ruleBasedResult.issues, aiResult.issues);
      aiResult.issues = allIssues;
      aiResult.issue_count = allIssues.length;

      if (allIssues.length > 0) {
        const hasCritical = allIssues.some(i => i.severity === 'critical');
        const hasHigh = allIssues.some(i => i.severity === 'high');
        aiResult.highest_severity = hasCritical ? 'critical' : hasHigh ? 'high' : 'medium';
        aiResult.overall_verdict = 'REQUEST_CHANGES';
      }

      console.log(`[AI] Final issues: ${allIssues.length}`);

      return {
        success: true,
        issueCount: allIssues.length,
        highestSeverity: aiResult.highest_severity,
        verdict: aiResult.overall_verdict,
        reviewMarkdown: buildMarkdownReview(aiResult, options),
        rawAnalysis: aiResult,
        model: 'llama-3.3-70b-versatile'
      };
    }

    throw new Error('AI returned invalid JSON');

  } catch (err) {
    console.error(`[AI] Groq error: ${err.message}`);

    // Fall back to rule-based only
    return {
      success: true,
      issueCount: ruleBasedResult.issues.length,
      highestSeverity: ruleBasedResult.highest_severity,
      verdict: ruleBasedResult.overall_verdict,
      reviewMarkdown: buildMarkdownReview(ruleBasedResult, options),
      rawAnalysis: ruleBasedResult,
      model: 'rule-based'
    };
  }
}

function parseJSON(rawText) {
  // Try 1: direct parse
  try { return JSON.parse(rawText); } catch (e) {}

  // Try 2: strip markdown fences
  try {
    const s = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/g, '').trim();
    return JSON.parse(s);
  } catch (e) {}

  // Try 3: extract between { and }
  try {
    const start = rawText.indexOf('{');
    const end = rawText.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(rawText.substring(start, end + 1));
    }
  } catch (e) {}

  // Try 4: fix backticks
  try {
    const start = rawText.indexOf('{');
    const end = rawText.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(rawText.substring(start, end + 1).replace(/`/g, "'"));
    }
  } catch (e) {}

  return null;
}

// Merge rule-based and AI issues, removing duplicates
function mergeIssues(ruleIssues, aiIssues) {
  const all = [...ruleIssues];
  for (const aiIssue of aiIssues) {
    const isDuplicate = ruleIssues.some(r =>
      r.title.toLowerCase().includes(aiIssue.title?.toLowerCase()?.substring(0, 10) || '') ||
      aiIssue.title?.toLowerCase().includes(r.title.toLowerCase().substring(0, 10))
    );
    if (!isDuplicate) {
      all.push({ ...aiIssue, id: all.length + 1 });
    }
  }
  return all;
}

// Rule-based scanner — 100% reliable, no AI needed
function detectIssuesByRules(diff) {
  const issues = [];
  let id = 1;
  const lines = diff.split('\n');

  // Get filename from diff
  let filename = 'unknown';
  const fileMatch = diff.match(/\+\+\+ b\/(.+)/);
  if (fileMatch) filename = fileMatch[1].trim();

  lines.forEach((line, idx) => {
    if (!line.startsWith('+') || line.startsWith('+++')) return;
    const lineNum = idx + 1;
    const content = line.substring(1);

    // ── SQL Injection ──────────────────────────────────────────────
    if (
      /`[^`]*(SELECT|INSERT|UPDATE|DELETE|DROP|WHERE)[^`]*\$\{/i.test(content) ||
      /query\s*\(\s*`[^`]*\$\{/i.test(content) ||
      /execute\s*\(\s*`[^`]*\$\{/i.test(content)
    ) {
      issues.push({
        id: id++,
        severity: 'critical',
        category: 'security',
        file: filename,
        line_reference: `line ~${lineNum}`,
        title: 'SQL Injection via Template Literal',
        description: 'User-controlled input is directly interpolated into a SQL query string using template literals. An attacker can manipulate this to bypass authentication, extract sensitive data, or destroy the database.',
        fix: "```js\n// ❌ WRONG — your code:\ndb.query(`SELECT * FROM users WHERE id='${userId}'`)\n\n// ✅ CORRECT — use parameterized queries:\ndb.query('SELECT * FROM users WHERE id = $1', [userId])\n```"
      });
    }

    // ── Hardcoded Secrets ──────────────────────────────────────────
    if (
      /(password|passwd|secret|token|api_?key|private_?key|auth)\s*[=:]\s*['"`][^'"`]{4,}['"`]/i.test(content) &&
      !/process\.env/i.test(content) &&
      !/example|placeholder|your_|<|>|\*{3}/i.test(content)
    ) {
      issues.push({
        id: id++,
        severity: 'critical',
        category: 'security',
        file: filename,
        line_reference: `line ~${lineNum}`,
        title: 'Hardcoded Secret / Credential in Source Code',
        description: 'A password, secret, or token is hardcoded directly in the source code. This credential is now exposed to anyone with repository access and will remain in git history permanently even if deleted later.',
        fix: "```js\n// ❌ WRONG — your code:\nconst token = jwt.sign({ id }, 'my-secret-key');\n\n// ✅ CORRECT — use environment variables:\nconst token = jwt.sign({ id }, process.env.JWT_SECRET);\n// Add to .env file: JWT_SECRET=<random-256-bit-string>\n// Generate with: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"\n```"
      });
    }

    // ── Plaintext Password Comparison ─────────────────────────────
    if (
      /password\s*[=!]=\s*req\.|req\.\S*password\s*[=!]=\s*/i.test(content) &&
      !/bcrypt|argon|hash|crypto|pbkdf/i.test(content)
    ) {
      issues.push({
        id: id++,
        severity: 'high',
        category: 'security',
        file: filename,
        line_reference: `line ~${lineNum}`,
        title: 'Plaintext Password Comparison',
        description: 'Password is being compared directly as a plain string. Passwords must always be stored as cryptographic hashes and compared using a constant-time function to prevent timing attacks.',
        fix: "```js\n// ❌ WRONG:\nif (user.password === req.body.password)\n\n// ✅ CORRECT:\nconst bcrypt = require('bcrypt');\nconst isValid = await bcrypt.compare(req.body.password, user.hashed_password);\nif (!isValid) return res.status(401).json({ error: 'Invalid credentials' });\n```"
      });
    }

    // ── eval() usage ───────────────────────────────────────────────
    if (/\beval\s*\(/.test(content)) {
      issues.push({
        id: id++,
        severity: 'critical',
        category: 'security',
        file: filename,
        line_reference: `line ~${lineNum}`,
        title: 'Dangerous eval() Usage',
        description: 'eval() executes arbitrary JavaScript code. If any user-controlled data reaches eval(), it allows Remote Code Execution (RCE) — one of the most severe security vulnerabilities.',
        fix: "```js\n// ❌ WRONG:\neval(userInput);\n\n// ✅ CORRECT — use safer alternatives:\nJSON.parse(userInput); // for JSON data\n// or restructure logic to avoid eval entirely\n```"
      });
    }

    // ── XSS via innerHTML ──────────────────────────────────────────
    if (/\.innerHTML\s*=/.test(content) && /req\.|user\.|input\.|param/i.test(content)) {
      issues.push({
        id: id++,
        severity: 'high',
        category: 'security',
        file: filename,
        line_reference: `line ~${lineNum}`,
        title: 'Cross-Site Scripting (XSS) via innerHTML',
        description: 'Setting innerHTML with user-controlled data allows attackers to inject malicious scripts that execute in victims\' browsers, stealing cookies, sessions, or credentials.',
        fix: "```js\n// ❌ WRONG:\nelement.innerHTML = userInput;\n\n// ✅ CORRECT:\nelement.textContent = userInput; // plain text, safe\n// or sanitize: element.innerHTML = DOMPurify.sanitize(userInput);\n```"
      });
    }

    // ── Missing await on async ─────────────────────────────────────
    if (
      /^\+\s*(const|let|var)\s+\w+\s*=\s*(db\.|User\.|Model\.|prisma\.)/.test(line) &&
      !/await/.test(content) &&
      !/\/\//.test(content)
    ) {
      issues.push({
        id: id++,
        severity: 'high',
        category: 'bug',
        file: filename,
        line_reference: `line ~${lineNum}`,
        title: 'Missing await on Async Database Call',
        description: 'A database call is assigned without await, so the variable will hold a Promise object instead of the actual result. This causes silent bugs where checks like .length or property access fail unexpectedly.',
        fix: "```js\n// ❌ WRONG:\nconst user = db.query('SELECT * FROM users WHERE id=$1', [id]);\n\n// ✅ CORRECT:\nconst user = await db.query('SELECT * FROM users WHERE id=$1', [id]);\n```"
      });
    }

    // ── TODO in production ─────────────────────────────────────────
    if (/\/\/\s*TODO|\/\/\s*FIXME|\/\/\s*HACK|\/\/\s*XXX/i.test(content)) {
      issues.push({
        id: id++,
        severity: 'low',
        category: 'quality',
        file: filename,
        line_reference: `line ~${lineNum}`,
        title: 'Unresolved TODO / FIXME Comment',
        description: 'A TODO or FIXME comment indicates incomplete or deferred work. This should be resolved before merging to production.',
        fix: 'Resolve the TODO comment or create a tracked issue for it before merging this PR.'
      });
    }

    // ── console.log in production ──────────────────────────────────
    if (/console\.(log|debug)\s*\(/.test(content) && /password|token|secret|key|auth/i.test(content)) {
      issues.push({
        id: id++,
        severity: 'high',
        category: 'security',
        file: filename,
        line_reference: `line ~${lineNum}`,
        title: 'Sensitive Data Logged to Console',
        description: 'Passwords, tokens, or secrets are being logged to the console. This exposes sensitive data in server logs which may be stored insecurely or visible to unauthorized parties.',
        fix: "```js\n// ❌ WRONG:\nconsole.log('User password:', password);\n\n// ✅ CORRECT:\nconsole.log('Login attempt for user:', username); // never log secrets\n```"
      });
    }
  });

  // Determine overall verdict
  const hasCritical = issues.some(i => i.severity === 'critical');
  const hasHigh = issues.some(i => i.severity === 'high');
  const hasMedium = issues.some(i => i.severity === 'medium');

  return {
    summary: issues.length > 0
      ? `Found ${issues.length} issue${issues.length !== 1 ? 's' : ''} including ${hasCritical ? 'critical security vulnerabilities' : hasHigh ? 'high severity issues' : 'low severity issues'} that must be fixed before merging.`
      : 'Code looks good! No obvious security issues or bugs detected.',
    overall_verdict: issues.length > 0 ? 'REQUEST_CHANGES' : 'APPROVE',
    highest_severity: hasCritical ? 'critical' : hasHigh ? 'high' : hasMedium ? 'medium' : issues.length > 0 ? 'low' : 'none',
    issue_count: issues.length,
    issues,
    positive_feedback: issues.length === 0 ? ['Clean code with no obvious security issues'] : [],
    suggestions: [
      'Add rate limiting to authentication endpoints to prevent brute force attacks.',
      'Consider adding input validation middleware (e.g. express-validator).',
      'Add security headers using the helmet npm package.'
    ]
  };
}

function buildMarkdownReview(analysis, context = {}) {
  const { prTitle, repoName, prAuthor } = context;
  const now = new Date().toUTCString();
  const verdictEmoji = { APPROVE: '✅', REQUEST_CHANGES: '❌', NEEDS_ATTENTION: '⚠️' }[analysis.overall_verdict] || '🔍';
  const severityEmoji = { critical: '🔴', high: '🟠', medium: '🟡', low: '🔵', none: '✅' };
  const categoryEmoji = { security: '🔒', bug: '🐛', performance: '⚡', quality: '🔧', testing: '🧪' };

  let md = `# 🤖 GitGuard AI — Code Review\n\n`;
  md += `> **${verdictEmoji} ${(analysis.overall_verdict || '').replace(/_/g, ' ')}** | ${analysis.summary || ''}\n\n---\n\n`;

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