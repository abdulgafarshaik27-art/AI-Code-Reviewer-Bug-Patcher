// GitGuard AI Dashboard — Frontend JS

const BASE = '';

// ── Tab Navigation ─────────────────────────────────────────────────────────
const navItems = document.querySelectorAll('.nav-item');

navItems.forEach(item => {
  item.addEventListener('click', (e) => {
    e.preventDefault();

    const selectedTab = item.dataset.tab;

    // Switch content tab
    switchTab(selectedTab);

    // Remove active class from all tabs
    navItems.forEach(nav => nav.classList.remove('active'));

    // Add active class to clicked tab
    item.classList.add('active');

    // Smooth scroll to top (small enhancement)
    window.scrollTo({
      top: 0,
      behavior: 'smooth'
    });
  });
});

///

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
    } else {
      throw new Error('not ok');
    }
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
    document.getElementById('stat-avgtime').textContent =
      data.avgTime ? `${(data.avgTime / 1000).toFixed(1)}s` : '—';

    renderTopRepos(data.byRepo || []);
    renderSeverityBars(data.bySeverity || []);
  } catch (e) {
    console.error('Stats error:', e);
  }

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
  } catch {
    el.innerHTML = '<div class="empty">Failed to load reviews</div>';
  }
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

    if (!data || data.length === 0) {
      el.innerHTML = '<div class="empty">No reviews found.</div>';
      return;
    }

    el.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Repo</th><th>PR</th><th>Author</th>
            <th>Severity</th><th>Issues</th><th>Time</th><th>Status</th><th>Date</th>
          </tr>
        </thead>
        <tbody>
          ${data.map(r => `
            <tr>
              <td style="font-family:var(--mono);font-size:0.78rem">${escHtml(r.repo_full_name)}</td>
              <td>
                ${r.pr_url
                  ? `<a href="${escHtml(r.pr_url)}" target="_blank" style="color:var(--accent2);font-family:var(--mono)">#${r.pr_number}</a>`
                  : `#${r.pr_number}`}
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
      </table>
    `;
  } catch (e) {
    el.innerHTML = `<div class="empty">Error: ${e.message}</div>`;
  }
}

// ── Repo Settings ───────────────────────────────────────────────────────────
async function loadRepoSettings() {
  const el = document.getElementById('reposList');
  try {
    const r = await fetch(`${BASE}/api/repos`);
    const { data } = await r.json();

    if (!data || data.length === 0) {
      el.innerHTML = '<div class="empty">No repositories configured yet.</div>';
      return;
    }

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
  } catch {
    el.innerHTML = '<div class="empty">Failed to load repositories</div>';
  }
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
    const r = await fetch(`${BASE}/api/repos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await r.json();
    if (data.success) {
      msg.className = 'msg success';
      msg.textContent = '✓ Settings saved for ' + body.repo_full_name;
      loadRepoSettings();
    } else {
      throw new Error(data.error);
    }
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

  if (!diff) {
    alert('Please paste a git diff first.');
    return;
  }

  btn.textContent = '⏳ Analyzing...';

  try {
    const r = await fetch(`${BASE}/api/test-review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diff, prTitle, repoName })
    });

    const { data, success, error } = await r.json();

    if (!success) throw new Error(error);

    resultPanel.style.display = '';
    const analysis = data.rawAnalysis || {};
    const issues = analysis.issues || [];

    const sevColors = { critical: 'var(--critical)', high: 'var(--high)', medium: 'var(--medium)', low: 'var(--low)' };
    const catIcons = { security: '🔒', bug: '🐛', performance: '⚡', quality: '🔧', testing: '🧪' };

    resultContent.innerHTML = `
      <div class="test-result-box">
        <div class="verdict-header">
          <span class="verdict ${analysis.overall_verdict || 'NEEDS_ATTENTION'}">${analysis.overall_verdict || 'NEEDS_ATTENTION'}</span>
          <span class="verdict-summary">${escHtml(analysis.summary || '')}</span>
          <span style="margin-left:auto;font-family:var(--mono);font-size:0.75rem;color:var(--text3)">${issues.length} issue${issues.length !== 1 ? 's' : ''}</span>
        </div>

        ${issues.length > 0 ? `
          <div class="issues-list">
            ${issues.map(issue => `
              <div class="issue-card">
                <div class="issue-card-header" style="border-left:3px solid ${sevColors[issue.severity]||'var(--text3)'}">
                  <span>${catIcons[issue.category] || '🔧'}</span>
                  <strong style="color:var(--text)">${escHtml(issue.title)}</strong>
                  <span style="font-family:var(--mono);font-size:0.72rem;color:${sevColors[issue.severity]||'var(--text3)'};margin-left:auto">${issue.severity?.toUpperCase()}</span>
                </div>
                <div class="issue-card-body">
                  <p>${escHtml(issue.description)}</p>
                  ${issue.file ? `<p style="font-family:var(--mono);font-size:0.72rem;color:var(--text3)">📄 ${escHtml(issue.file)} ${issue.line_reference ? '· ' + escHtml(issue.line_reference) : ''}</p>` : ''}
                  ${issue.fix ? `<pre>${escHtml(issue.fix)}</pre>` : ''}
                </div>
              </div>
            `).join('')}
          </div>
        ` : `<div style="padding:1rem;text-align:center;color:var(--accent);font-family:var(--mono)">✓ No issues found — code looks good!</div>`}

        ${(analysis.positive_feedback || []).length > 0 ? `
          <div style="margin-top:1rem;padding:0.75rem 1rem;background:rgba(0,229,160,0.05);border:1px solid rgba(0,229,160,0.15);border-radius:6px">
            <div style="font-family:var(--mono);font-size:0.7rem;color:var(--accent);margin-bottom:0.5rem">POSITIVE FEEDBACK</div>
            ${(analysis.positive_feedback||[]).map(f => `<div style="font-size:0.82rem;color:var(--text2);padding:0.2rem 0">✓ ${escHtml(f)}</div>`).join('')}
          </div>
        ` : ''}
      </div>
    `;

  } catch (err) {
    resultPanel.style.display = '';
    resultContent.innerHTML = `<div class="msg error">Error: ${escHtml(err.message)}</div>`;
  } finally {
    btn.textContent = '▶ Run AI Review';
  }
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

// ── Refresh All ─────────────────────────────────────────────────────────────
function refreshAll() {
  const active = document.querySelector('.tab-content.active')?.id?.replace('tab-', '');
  if (active) {
    if (active === 'dashboard') loadDashboard();
    else if (active === 'reviews') loadReviews();
    else if (active === 'repos') loadRepoSettings();
  }
  checkServerStatus();
}

// ── Utilities ────────────────────────────────────────────────────────────────
function escHtml(str) {
  if (str == null) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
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
