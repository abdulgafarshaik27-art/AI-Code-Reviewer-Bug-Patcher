// GitGuard AI Dashboard — Frontend JS

const BASE = '';

// ── Tab Navigation ─────────────────────────────────────────────────────────
document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', e => {
    e.preventDefault();
    const tab = item.dataset.tab;
    switchTab(tab);
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    item.classList.add('active');
  });
});

function switchTab(tab) {
  document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
  const el = document.getElementById(`tab-${tab}`);
  if (el) el.classList.add('active');
  document.getElementById('tabTitle').textContent = tab.charAt(0).toUpperCase() + tab.slice(1);
  if (tab === 'dashboard') loadDashboard();
  if (tab === 'reviews') loadReviews();
  if (tab === 'repos') loadRepoSettings();
}

// ── Server Status ───────────────────────────────────────────────────────────
async function checkServerStatus() {
  try {
    const r = await fetch(`${BASE}/health`);
    const dot = document.getElementById('serverStatus');
    const txt = document.getElementById('serverStatusText');
    if (r.ok) {
      dot.className = 'status-dot online';
      txt.textContent = 'Online';
    } else throw new Error();
  } catch {
    document.getElementById('serverStatus').className = 'status-dot error';
    document.getElementById('serverStatusText').textContent = 'Offline';
  }
}

// ── Dashboard ───────────────────────────────────────────────────────────────
async function loadDashboard() {
  try {
    const r = await fetch(`${BASE}/api/stats`);
    const { data } = await r.json();
    document.getElementById('stat-total').textContent = data.total ?? '0';
    document.getElementById('stat-today').textContent = data.today ?? '0';
    document.getElementById('stat-issues').textContent = data.issues ?? '0';
    document.getElementById('stat-avgtime').textContent = data.avgTime ? `${(data.avgTime / 1000).toFixed(1)}s` : '—';
    renderTopRepos(data.byRepo || []);
    renderSeverityBars(data.bySeverity || []);
  } catch (e) { console.error('Stats error:', e); }
  await loadRecentReviews();
}

async function loadRecentReviews() {
  const el = document.getElementById('recentReviews');
  try {
    const r = await fetch(`${BASE}/api/reviews?limit=8`);
    const { data } = await r.json();
    if (!data || data.length === 0) {
      el.innerHTML = '<div class="empty">No reviews yet. Open a PR to get started!</div>';
      return;
    }
    el.innerHTML = data.map(rev => `
      <div class="review-item">
        <div class="sev-badge ${rev.severity || 'none'}"></div>
        <div class="review-info">
          <div class="review-pr">${escHtml(rev.repo_full_name)} #${rev.pr_number}</div>
          <div class="review-meta">${escHtml(rev.pr_title || 'Untitled')} · ${timeAgo(rev.created_at)}</div>
        </div>
        <div class="review-issues ${rev.issues_found === 0 ? 'zero' : ''}">
          ${rev.issues_found === 0 ? '✓' : rev.issues_found + ' issues'}
        </div>
      </div>
    `).join('');
  } catch { el.innerHTML = '<div class="empty">Failed to load reviews</div>'; }
}

function renderTopRepos(byRepo) {
  const el = document.getElementById('topRepos');
  if (!byRepo.length) { el.innerHTML = '<div class="empty">No repos yet</div>'; return; }
  const max = byRepo[0]?.count || 1;
  el.innerHTML = byRepo.map(r => `
    <div class="repo-chart-item">
      <div class="repo-chart-name" title="${escHtml(r.repo_full_name)}">${escHtml(r.repo_full_name)}</div>
      <div class="repo-chart-bar"><div class="repo-chart-fill" style="width:${(r.count/max)*100}%"></div></div>
      <div class="repo-chart-num">${r.count}</div>
    </div>
  `).join('');
}

function renderSeverityBars(bySeverity) {
  const el = document.getElementById('severityChart');
  const sevs = ['critical','high','medium','low','none'];
  const data = {};
  bySeverity.forEach(r => { data[r.severity] = r.count; });
  const max = Math.max(1, ...Object.values(data));
  el.innerHTML = sevs.map(s => `
    <div class="sev-bar">
      <div class="sev-bar-label">${s}</div>
      <div class="sev-bar-track"><div class="sev-bar-fill ${s}" style="width:${((data[s]||0)/max)*100}%"></div></div>
      <div class="sev-bar-count">${data[s] || 0}</div>
    </div>
  `).join('');
}

// ── Reviews Table ───────────────────────────────────────────────────────────
async function loadReviews() {
  const el = document.getElementById('reviewsTable');
  el.innerHTML = '<div class="loading">Loading reviews...</div>';
  const repo = document.getElementById('repoFilter')?.value?.trim() || '';
  const url = `${BASE}/api/reviews?limit=50${repo ? '&repo=' + encodeURIComponent(repo) : ''}`;
  try {
    const r = await fetch(url);
    const { data } = await r.json();
    if (!data || data.length === 0) { el.innerHTML = '<div class="empty">No reviews found.</div>'; return; }
    el.innerHTML = `
      <table>
        <thead><tr><th>Repo</th><th>PR</th><th>Author</th><th>Severity</th><th>Issues</th><th>Time</th><th>Status</th><th>Date</th></tr></thead>
        <tbody>
          ${data.map(r => `
            <tr>
              <td style="font-family:var(--mono);font-size:0.78rem">${escHtml(r.repo_full_name)}</td>
              <td>
                ${r.pr_url ? `<a href="${escHtml(r.pr_url)}" target="_blank" style="color:var(--accent2);font-family:var(--mono)">#${r.pr_number}</a>` : `#${r.pr_number}`}
                <div style="font-size:0.72rem;color:var(--text3);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(r.pr_title||'')}</div>
              </td>
              <td style="font-family:var(--mono);font-size:0.78rem">@${escHtml(r.pr_author||'')}</td>
              <td><span class="sev-badge ${r.severity||'none'}" style="display:inline-block;margin-right:0.3rem"></span>${r.severity||'none'}</td>
              <td style="font-family:var(--mono)">${r.issues_found || 0}</td>
              <td style="font-family:var(--mono);font-size:0.78rem">${r.processing_time_ms ? (r.processing_time_ms/1000).toFixed(1)+'s' : '—'}</td>
              <td><span style="font-size:0.72rem;color:${r.status==='completed'?'var(--accent)':r.status==='failed'?'var(--critical)':'var(--warn)'}">${r.status}</span></td>
              <td style="font-size:0.75rem;color:var(--text3)">${timeAgo(r.created_at)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>`;
  } catch (e) { el.innerHTML = `<div class="empty">Error: ${e.message}</div>`; }
}

// ── Repo Settings ───────────────────────────────────────────────────────────
async function loadRepoSettings() {
  const el = document.getElementById('reposList');
  try {
    const r = await fetch(`${BASE}/api/repos`);
    const { data } = await r.json();
    if (!data || data.length === 0) { el.innerHTML = '<div class="empty">No repositories configured yet.</div>'; return; }
    el.innerHTML = `<div class="repo-settings-list">` + data.map(r => `
      <div class="repo-settings-item">
        <div class="repo-settings-name">${escHtml(r.repo_full_name)}</div>
        <div class="repo-settings-tags">
          <span class="tag ${r.is_active ? 'on' : ''}">${r.is_active ? 'Active' : 'Paused'}</span>
          ${r.strict_mode ? '<span class="tag warn">Strict</span>' : ''}
          ${r.check_security ? '<span class="tag on">Security</span>' : ''}
          ${r.check_performance ? '<span class="tag on">Perf</span>' : ''}
          ${r.check_bugs ? '<span class="tag on">Bugs</span>' : ''}
          ${r.ignore_styling ? '<span class="tag">No Style</span>' : ''}
        </div>
      </div>
    `).join('') + '</div>';
  } catch { el.innerHTML = '<div class="empty">Failed to load repositories</div>'; }
}

async function saveRepoSettings(e) {
  e.preventDefault();
  const msg = document.getElementById('settingsMsg');
  const body = {
    repo_full_name: document.getElementById('s-repo').value.trim(),
    is_active: document.getElementById('s-active').checked,
    strict_mode: document.getElementById('s-strict').checked,
    check_security: document.getElementById('s-security').checked,
    check_performance: document.getElementById('s-perf').checked,
    check_bugs: document.getElementById('s-bugs').checked,
    ignore_styling: document.getElementById('s-styling').checked,
    ignore_tests: document.getElementById('s-tests').checked,
    min_severity: document.getElementById('s-minsev').value
  };
  try {
    const r = await fetch(`${BASE}/api/repos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await r.json();
    if (data.success) {
      msg.className = 'msg success';
      msg.textContent = '✓ Settings saved for ' + body.repo_full_name;
      loadRepoSettings();
    } else throw new Error(data.error);
  } catch (err) {
    msg.className = 'msg error';
    msg.textContent = '✗ Error: ' + err.message;
  }
  setTimeout(() => { msg.textContent = ''; msg.className = 'msg'; }, 4000);
}

// ── Test Review ─────────────────────────────────────────────────────────────
async function runTestReview() {
  const btn = document.getElementById('testBtnText');
  const resultPanel = document.getElementById('testResult');
  const resultContent = document.getElementById('testResultContent');

  const diff = document.getElementById('test-diff').value.trim();
  const prTitle = document.getElementById('test-title').value.trim();
  const repoName = document.getElementById('test-repo').value.trim();

  if (!diff) { alert('Please paste a git diff first.'); return; }

  btn.textContent = '⏳ Analyzing...';
  resultPanel.style.display = 'none';

  try {
    const r = await fetch(`${BASE}/api/test-review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diff, prTitle, repoName })
    });

    const json = await r.json();

    if (!json.success) {
      resultPanel.style.display = '';
      resultContent.innerHTML = `<div class="msg error">❌ Error: ${escHtml(json.error)}</div>`;
      return;
    }

    const data = json.data;
    const analysis = data.rawAnalysis || {};
    const issues = analysis.issues || [];

    const sevColors  = { critical: '#ff4d6d', high: '#ff8c42', medium: '#ffb020', low: '#4da6ff' };
    const catIcons   = { security: '🔒', bug: '🐛', performance: '⚡', quality: '🔧', testing: '🧪' };
    const verdictCls = { APPROVE: 'APPROVE', REQUEST_CHANGES: 'REQUEST_CHANGES', NEEDS_ATTENTION: 'NEEDS_ATTENTION' };
    const verdictEm  = { APPROVE: '✅', REQUEST_CHANGES: '❌', NEEDS_ATTENTION: '⚠️' };

    const verdict = analysis.overall_verdict || 'NEEDS_ATTENTION';

    // Group issues by severity for ordered display
    const order = ['critical', 'high', 'medium', 'low'];
    const grouped = {};
    order.forEach(s => grouped[s] = []);
    issues.forEach(issue => {
      const s = (issue.severity || 'low').toLowerCase();
      if (grouped[s]) grouped[s].push(issue);
      else grouped['low'].push(issue);
    });

    let issuesHTML = '';
    order.forEach(severity => {
      if (!grouped[severity].length) return;
      const sevLabel = severity.toUpperCase();
      const sevColor = sevColors[severity] || '#4da6ff';
      const sevEmoji = { critical: '🔴', high: '🟠', medium: '🟡', low: '🔵' }[severity] || '🔵';

      issuesHTML += `
        <div class="sev-section">
          <div class="sev-section-title" style="color:${sevColor}">
            ${sevEmoji} ${sevLabel} SEVERITY
          </div>`;

      grouped[severity].forEach(issue => {
        const catIcon = catIcons[issue.category] || '🔧';
        const fixHTML = issue.fix ? renderFix(issue.fix) : '';

        issuesHTML += `
          <div class="issue-card" style="border-left:3px solid ${sevColor}">
            <div class="issue-card-header">
              <span class="issue-cat-icon">${catIcon}</span>
              <strong class="issue-title">${escHtml(issue.title)}</strong>
              <span class="issue-sev-badge" style="background:${sevColor}20;color:${sevColor};border:1px solid ${sevColor}40">
                ${sevLabel}
              </span>
            </div>
            <div class="issue-card-body">
              <p class="issue-description">${escHtml(issue.description)}</p>
              ${issue.file ? `
                <div class="issue-location">
                  <span class="issue-file">📄 ${escHtml(issue.file)}</span>
                  ${issue.line_reference ? `<span class="issue-line"> · ${escHtml(issue.line_reference)}</span>` : ''}
                </div>` : ''}
              ${fixHTML ? `
                <div class="issue-fix">
                  <div class="issue-fix-label">✅ Suggested Fix</div>
                  ${fixHTML}
                </div>` : ''}
            </div>
          </div>`;
      });

      issuesHTML += `</div>`;
    });

    const positiveFeedback = (analysis.positive_feedback || []).filter(Boolean);
    const suggestions = (analysis.suggestions || []).filter(Boolean);

    resultPanel.style.display = '';
    resultContent.innerHTML = `
      <div class="review-result-wrap">

        <!-- Verdict header -->
        <div class="verdict-bar verdict-${verdictCls[verdict] || 'NEEDS_ATTENTION'}">
          <span class="verdict-emoji">${verdictEm[verdict] || '🔍'}</span>
          <div class="verdict-info">
            <span class="verdict-label">${verdict.replace(/_/g, ' ')}</span>
            <span class="verdict-summary">${escHtml(analysis.summary || '')}</span>
          </div>
          <span class="verdict-count">${issues.length} issue${issues.length !== 1 ? 's' : ''}</span>
        </div>

        <!-- Issues -->
        ${issues.length > 0 ? `
          <div class="issues-section">
            <div class="section-heading">🔍 Issues Found (${issues.length})</div>
            ${issuesHTML}
          </div>
        ` : `
          <div class="no-issues">
            <span class="no-issues-icon">✅</span>
            <span>No issues found — code looks good!</span>
          </div>
        `}

        <!-- Positive feedback -->
        ${positiveFeedback.length ? `
          <div class="feedback-section">
            <div class="section-heading">👍 What's Good</div>
            ${positiveFeedback.map(f => `<div class="feedback-item">✓ ${escHtml(f)}</div>`).join('')}
          </div>
        ` : ''}

        <!-- Suggestions -->
        ${suggestions.length ? `
          <div class="suggestions-section">
            <div class="section-heading">💡 Suggestions</div>
            ${suggestions.map(s => `<div class="suggestion-item">→ ${escHtml(s)}</div>`).join('')}
          </div>
        ` : ''}

        <div class="review-footer">🤖 GitGuard AI · Groq Llama 3.3 70B · ${new Date().toLocaleString()}</div>
      </div>

      <style>
        .review-result-wrap { font-family: var(--sans); }

        /* Verdict bar */
        .verdict-bar {
          display: flex; align-items: center; gap: 1rem;
          padding: 1rem 1.25rem; border-radius: 8px; margin-bottom: 1.5rem;
          border: 1px solid;
        }
        .verdict-APPROVE        { background: rgba(0,229,160,0.08); border-color: rgba(0,229,160,0.25); }
        .verdict-REQUEST_CHANGES{ background: rgba(255,77,109,0.08); border-color: rgba(255,77,109,0.25); }
        .verdict-NEEDS_ATTENTION{ background: rgba(255,176,32,0.08); border-color: rgba(255,176,32,0.25); }
        .verdict-emoji  { font-size: 1.5rem; }
        .verdict-info   { flex: 1; display: flex; flex-direction: column; gap: 0.2rem; }
        .verdict-label  { font-family: var(--mono); font-weight: 700; font-size: 0.85rem; letter-spacing: 0.05em; }
        .verdict-APPROVE         .verdict-label { color: var(--accent); }
        .verdict-REQUEST_CHANGES .verdict-label { color: #ff4d6d; }
        .verdict-NEEDS_ATTENTION .verdict-label { color: #ffb020; }
        .verdict-summary{ font-size: 0.85rem; color: var(--text2); }
        .verdict-count  { font-family: var(--mono); font-size: 0.78rem; color: var(--text3); white-space: nowrap; }

        /* Sections */
        .section-heading {
          font-family: var(--mono); font-size: 0.72rem; text-transform: uppercase;
          letter-spacing: 0.12em; color: var(--text2);
          margin: 0 0 0.75rem; padding-bottom: 0.5rem;
          border-bottom: 1px solid var(--border);
        }
        .issues-section, .feedback-section, .suggestions-section {
          margin-bottom: 1.5rem;
        }
        .sev-section { margin-bottom: 1rem; }
        .sev-section-title {
          font-family: var(--mono); font-size: 0.68rem; font-weight: 700;
          letter-spacing: 0.12em; margin-bottom: 0.5rem;
        }

        /* Issue cards */
        .issue-card {
          background: var(--bg3); border: 1px solid var(--border);
          border-radius: 6px; margin-bottom: 0.6rem; overflow: hidden;
        }
        .issue-card-header {
          display: flex; align-items: center; gap: 0.6rem;
          padding: 0.7rem 1rem; background: rgba(0,0,0,0.15);
          flex-wrap: wrap;
        }
        .issue-cat-icon { font-size: 1rem; }
        .issue-title { color: var(--text); font-size: 0.88rem; flex: 1; min-width: 0; }
        .issue-sev-badge {
          font-family: var(--mono); font-size: 0.65rem; font-weight: 700;
          padding: 0.15rem 0.5rem; border-radius: 4px; white-space: nowrap;
          letter-spacing: 0.05em;
        }
        .issue-card-body { padding: 0.85rem 1rem; }
        .issue-description {
          color: var(--text2); font-size: 0.84rem; line-height: 1.65;
          margin-bottom: 0.5rem;
        }
        .issue-location {
          font-family: var(--mono); font-size: 0.72rem;
          color: var(--text3); margin-bottom: 0.75rem;
        }
        .issue-file { color: var(--accent2); }
        .issue-line { color: var(--text3); }

        /* Fix block */
        .issue-fix { margin-top: 0.75rem; }
        .issue-fix-label {
          font-size: 0.75rem; font-weight: 600; color: var(--accent);
          margin-bottom: 0.4rem; font-family: var(--mono);
        }
        .fix-code-block {
          background: #0a0c0f; border: 1px solid var(--border);
          border-radius: 6px; padding: 0.85rem 1rem;
          font-family: var(--mono); font-size: 0.76rem;
          line-height: 1.7; overflow-x: auto;
          white-space: pre; color: #e2e8f0;
        }
        .fix-code-block .line-add    { color: #6ee7b7; }
        .fix-code-block .line-remove { color: #fca5a5; opacity: 0.7; }
        .fix-code-block .line-comment{ color: #6b7280; font-style: italic; }
        .fix-code-block .line-keyword{ color: #93c5fd; }

        /* No issues */
        .no-issues {
          display: flex; align-items: center; gap: 0.75rem;
          padding: 1.5rem; justify-content: center;
          color: var(--accent); font-family: var(--mono); font-size: 0.9rem;
          background: rgba(0,229,160,0.05); border: 1px solid rgba(0,229,160,0.15);
          border-radius: 8px; margin-bottom: 1.5rem;
        }
        .no-issues-icon { font-size: 1.5rem; }

        /* Feedback & suggestions */
        .feedback-item, .suggestion-item {
          font-size: 0.84rem; color: var(--text2); padding: 0.35rem 0;
          border-bottom: 1px solid var(--border); line-height: 1.6;
        }
        .feedback-item { color: var(--accent); }

        /* Footer */
        .review-footer {
          font-family: var(--mono); font-size: 0.68rem; color: var(--text3);
          text-align: right; padding-top: 1rem;
          border-top: 1px solid var(--border); margin-top: 1rem;
        }
      </style>`;

  } catch (err) {
    resultPanel.style.display = '';
    resultContent.innerHTML = `<div class="msg error">❌ Fetch error: ${escHtml(err.message)}<br><small>Make sure the server is running on port 3000.</small></div>`;
  } finally {
    btn.textContent = '▶ Run AI Review';
  }
}

// ── Render fix block: strip markdown fences, syntax-highlight lines ─────────
function renderFix(fixText) {
  if (!fixText) return '';

  // Strip outer markdown code fences  ```js ... ```
  let code = fixText.trim();
  code = code.replace(/^```[a-zA-Z]*\n?/m, '').replace(/```\s*$/m, '').trim();

  // Split into lines and apply lightweight syntax highlighting
  const lines = code.split('\n');
  const highlighted = lines.map(line => {
    const esc = escHtml(line);
    if (/^\s*\/\//.test(line))   return `<span class="line-comment">${esc}</span>`;
    if (/^\s*#/.test(line))      return `<span class="line-comment">${esc}</span>`;
    if (/^\+/.test(line))        return `<span class="line-add">${esc}</span>`;
    if (/^-/.test(line))         return `<span class="line-remove">${esc}</span>`;
    return esc;
  }).join('\n');

  return `<div class="fix-code-block">${highlighted}</div>`;
}

// ── Webhook URL ─────────────────────────────────────────────────────────────
function copyWebhook() {
  const url = document.getElementById('webhookUrl').textContent;
  navigator.clipboard.writeText(url).then(() => {
    const btn = document.querySelector('.btn-copy');
    btn.textContent = 'Copied!';
    setTimeout(() => btn.textContent = 'Copy', 2000);
  });
}

function updateWebhookUrl() {
  const url = `${window.location.origin}/webhook/github`;
  document.getElementById('webhookUrl').textContent = url;
}

function refreshAll() {
  const active = document.querySelector('.tab-content.active')?.id?.replace('tab-', '');
  if (active === 'dashboard') loadDashboard();
  else if (active === 'reviews') loadReviews();
  else if (active === 'repos') loadRepoSettings();
  checkServerStatus();
}

// ── Utilities ────────────────────────────────────────────────────────────────
function escHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;');
}

function timeAgo(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

// ── Init ─────────────────────────────────────────────────────────────────────
updateWebhookUrl();
checkServerStatus();
loadDashboard();
setInterval(checkServerStatus, 30000);