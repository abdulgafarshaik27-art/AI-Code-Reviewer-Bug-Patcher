// GitGuard AI Dashboard — Improved Frontend JS

const BASE = '';

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

const SEVERITIES = ['critical', 'high', 'medium', 'low', 'none'];

const TAB_LOADERS = {
  dashboard: loadDashboard,
  reviews: loadReviews,
  repos: loadRepoSettings
};

// ─────────────────────────────────────────────────────────────
// DOM Helpers
// ─────────────────────────────────────────────────────────────

const $ = id => document.getElementById(id);

const navItems = document.querySelectorAll('.nav-item');
const tabContents = document.querySelectorAll('.tab-content');

// ─────────────────────────────────────────────────────────────
// API Helper
// ─────────────────────────────────────────────────────────────

async function api(path, options = {}) {
  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, 10000);

  try {
    const response = await fetch(`${BASE}${path}`, {
      ...options,
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const json = await response.json();

    if (json.success === false) {
      throw new Error(json.error || 'API Error');
    }

    return json.data ?? json;

  } finally {
    clearTimeout(timeout);
  }
}

// ─────────────────────────────────────────────────────────────
// Utilities
// ─────────────────────────────────────────────────────────────

function escHtml(str = '') {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function timeAgo(dateStr) {
  const timestamp = new Date(dateStr).getTime();

  if (Number.isNaN(timestamp)) {
    return 'unknown';
  }

  const diff = Date.now() - timestamp;

  const minutes = Math.floor(diff / 60000);

  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);

  if (hours < 24) return `${hours}h ago`;

  return `${Math.floor(hours / 24)}d ago`;
}

function renderMessage(el, message, type = 'empty') {
  el.innerHTML = `<div class="${type}">${escHtml(message)}</div>`;
}

function setLoading(el, text = 'Loading...') {
  el.innerHTML = `<div class="loading">${escHtml(text)}</div>`;
}

// ─────────────────────────────────────────────────────────────
// Navigation
// ─────────────────────────────────────────────────────────────

navItems.forEach(item => {
  item.addEventListener('click', handleTabClick);
});

function handleTabClick(e) {
  e.preventDefault();

  const selected = e.currentTarget;
  const tab = selected.dataset.tab;

  switchTab(tab);

  document
    .querySelector('.nav-item.active')
    ?.classList.remove('active');

  selected.classList.add('active');
}

async function switchTab(tab) {
  tabContents.forEach(el => {
    el.classList.remove('active');
  });

  $(`tab-${tab}`)?.classList.add('active');

  $('tabTitle').textContent =
    tab.charAt(0).toUpperCase() + tab.slice(1);

  await TAB_LOADERS[tab]?.();
}

// ─────────────────────────────────────────────────────────────
// Server Status
// ─────────────────────────────────────────────────────────────

async function checkServerStatus() {
  try {
    await api('/health');

    $('serverStatus').className = 'status-dot online';
    $('serverStatusText').textContent = 'Online';

  } catch {
    $('serverStatus').className = 'status-dot error';
    $('serverStatusText').textContent = 'Offline';
  }
}

// ─────────────────────────────────────────────────────────────
// Dashboard
// ─────────────────────────────────────────────────────────────

async function loadDashboard() {
  try {
    const data = await api('/api/stats');

    $('stat-total').textContent = data.total ?? '0';
    $('stat-today').textContent = data.today ?? '0';
    $('stat-issues').textContent = data.issues ?? '0';

    $('stat-avgtime').textContent =
      data.avgTime
        ? `${(data.avgTime / 1000).toFixed(1)}s`
        : '—';

    renderTopRepos(data.byRepo || []);
    renderSeverityBars(data.bySeverity || []);

  } catch (err) {
    console.error('Dashboard error:', err);
  }

  await loadRecentReviews();
}

async function loadRecentReviews() {
  const el = $('recentReviews');

  try {
    const data = await api('/api/reviews?limit=8');

    if (!data?.length) {
      return renderMessage(
        el,
        'No reviews yet. Open a PR to get started!'
      );
    }

    el.innerHTML = data.map(rev => `
      <div class="review-item">

        <div class="sev-badge ${rev.severity || 'none'}"></div>

        <div class="review-info">
          <div class="review-pr">
            ${escHtml(rev.repo_full_name)} #${rev.pr_number}
          </div>

          <div class="review-meta">
            ${escHtml(rev.pr_title || 'Untitled')}
            ·
            ${timeAgo(rev.created_at)}
          </div>
        </div>

        <div class="review-issues ${rev.issues_found === 0 ? 'zero' : ''}">
          ${rev.issues_found === 0
            ? '✓'
            : `${rev.issues_found} issues`}
        </div>

      </div>
    `).join('');

  } catch {
    renderMessage(el, 'Failed to load reviews');
  }
}

function renderTopRepos(byRepo) {
  const el = $('topRepos');

  if (!byRepo.length) {
    return renderMessage(el, 'No repos yet');
  }

  const max = byRepo[0]?.count || 1;

  el.innerHTML = byRepo.map(repo => `
    <div class="repo-chart-item">

      <div
        class="repo-chart-name"
        title="${escHtml(repo.repo_full_name)}"
      >
        ${escHtml(repo.repo_full_name)}
      </div>

      <div class="repo-chart-bar">
        <div
          class="repo-chart-fill"
          style="width:${(repo.count / max) * 100}%"
        ></div>
      </div>

      <div class="repo-chart-num">
        ${repo.count}
      </div>

    </div>
  `).join('');
}

function renderSeverityBars(bySeverity) {
  const el = $('severityChart');

  const data = {};

  bySeverity.forEach(item => {
    data[item.severity] = item.count;
  });

  const max = Math.max(1, ...Object.values(data));

  el.innerHTML = SEVERITIES.map(sev => `
    <div class="sev-bar">

      <div class="sev-bar-label">
        ${sev}
      </div>

      <div class="sev-bar-track">
        <div
          class="sev-bar-fill ${sev}"
          style="width:${((data[sev] || 0) / max) * 100}%"
        ></div>
      </div>

      <div class="sev-bar-count">
        ${data[sev] || 0}
      </div>

    </div>
  `).join('');
}

// ─────────────────────────────────────────────────────────────
// Reviews
// ─────────────────────────────────────────────────────────────

async function loadReviews() {
  const el = $('reviewsTable');

  setLoading(el, 'Loading reviews...');

  const repo =
    $('repoFilter')?.value?.trim() || '';

  const url =
    `/api/reviews?limit=50${
      repo
        ? '&repo=' + encodeURIComponent(repo)
        : ''
    }`;

  try {
    const data = await api(url);

    if (!data?.length) {
      return renderMessage(el, 'No reviews found.');
    }

    el.innerHTML = `
      <table>

        <thead>
          <tr>
            <th>Repo</th>
            <th>PR</th>
            <th>Author</th>
            <th>Severity</th>
            <th>Issues</th>
            <th>Time</th>
            <th>Status</th>
            <th>Date</th>
          </tr>
        </thead>

        <tbody>

          ${data.map(r => `
            <tr>

              <td class="mono-small">
                ${escHtml(r.repo_full_name)}
              </td>

              <td>

                ${
                  r.pr_url
                    ? `
                      <a
                        href="${escHtml(r.pr_url)}"
                        target="_blank"
                        class="pr-link"
                      >
                        #${r.pr_number}
                      </a>
                    `
                    : `#${r.pr_number}`
                }

                <div class="review-title">
                  ${escHtml(r.pr_title || '')}
                </div>

              </td>

              <td class="mono-small">
                @${escHtml(r.pr_author || '')}
              </td>

              <td>
                <span class="sev-badge ${r.severity || 'none'}"></span>
                ${r.severity || 'none'}
              </td>

              <td class="mono-small">
                ${r.issues_found || 0}
              </td>

              <td class="mono-small">
                ${
                  r.processing_time_ms
                    ? `${(r.processing_time_ms / 1000).toFixed(1)}s`
                    : '—'
                }
              </td>

              <td>
                <span class="status-${r.status}">
                  ${r.status}
                </span>
              </td>

              <td class="date-small">
                ${timeAgo(r.created_at)}
              </td>

            </tr>
          `).join('')}

        </tbody>

      </table>
    `;

  } catch (err) {
    renderMessage(el, err.message, 'error');
  }
}

// ─────────────────────────────────────────────────────────────
// Repo Settings
// ─────────────────────────────────────────────────────────────

async function loadRepoSettings() {
  const el = $('reposList');

  try {
    const data = await api('/api/repos');

    if (!data?.length) {
      return renderMessage(
        el,
        'No repositories configured yet.'
      );
    }

    el.innerHTML = `
      <div class="repo-settings-list">

        ${data.map(repo => `
          <div class="repo-settings-item">

            <div class="repo-settings-name">
              ${escHtml(repo.repo_full_name)}
            </div>

            <div class="repo-settings-tags">

              <span class="tag ${repo.is_active ? 'on' : ''}">
                ${repo.is_active ? 'Active' : 'Paused'}
              </span>

              ${repo.strict_mode
                ? '<span class="tag warn">Strict</span>'
                : ''}

              ${repo.check_security
                ? '<span class="tag on">Security</span>'
                : ''}

              ${repo.check_performance
                ? '<span class="tag on">Perf</span>'
                : ''}

              ${repo.check_bugs
                ? '<span class="tag on">Bugs</span>'
                : ''}

              ${repo.ignore_styling
                ? '<span class="tag">No Style</span>'
                : ''}

            </div>

          </div>
        `).join('')}

      </div>
    `;

  } catch {
    renderMessage(el, 'Failed to load repositories');
  }
}

async function saveRepoSettings(e) {
  e.preventDefault();

  const msg = $('settingsMsg');

  const body = {
    repo_full_name: $('s-repo').value.trim(),
    is_active: $('s-active').checked,
    strict_mode: $('s-strict').checked,
    check_security: $('s-security').checked,
    check_performance: $('s-perf').checked,
    check_bugs: $('s-bugs').checked,
    ignore_styling: $('s-styling').checked,
    ignore_tests: $('s-tests').checked,
    min_severity: $('s-minsev').value
  };

  try {
    await api('/api/repos', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    msg.className = 'msg success';
    msg.textContent =
      `✓ Settings saved for ${body.repo_full_name}`;

    await loadRepoSettings();

  } catch (err) {
    msg.className = 'msg error';
    msg.textContent = `✗ Error: ${err.message}`;
  }

  setTimeout(() => {
    msg.textContent = '';
    msg.className = 'msg';
  }, 4000);
}

// ─────────────────────────────────────────────────────────────
// Test Review
// ─────────────────────────────────────────────────────────────

async function runTestReview() {
  const btn = $('testBtn');
  const btnText = $('testBtnText');

  const resultPanel = $('testResult');
  const resultContent = $('testResultContent');

  const diff = $('test-diff').value.trim();
  const prTitle = $('test-title').value.trim();
  const repoName = $('test-repo').value.trim();

  if (!diff) {
    alert('Please paste a git diff first.');
    return;
  }

  btn.disabled = true;
  btnText.textContent = '⏳ Analyzing...';

  try {
    const result = await api('/api/test-review', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        diff,
        prTitle,
        repoName
      })
    });

    resultPanel.style.display = '';

    const analysis = result.rawAnalysis || {};
    const issues = analysis.issues || [];

    resultContent.innerHTML = `
      <div class="test-result-box">

        <div class="verdict-header">

          <span class="verdict ${analysis.overall_verdict || 'NEEDS_ATTENTION'}">
            ${analysis.overall_verdict || 'NEEDS_ATTENTION'}
          </span>

          <span class="verdict-summary">
            ${escHtml(analysis.summary || '')}
          </span>

          <span class="issues-counter">
            ${issues.length} issue${issues.length !== 1 ? 's' : ''}
          </span>

        </div>

      </div>
    `;

  } catch (err) {
    resultPanel.style.display = '';

    resultContent.innerHTML = `
      <div class="msg error">
        Error: ${escHtml(err.message)}
      </div>
    `;

  } finally {
    btn.disabled = false;
    btnText.textContent = '▶ Run AI Review';
  }
}

// ─────────────────────────────────────────────────────────────
// Webhook
// ─────────────────────────────────────────────────────────────

async function copyWebhook() {
  try {
    await navigator.clipboard.writeText(
      $('webhookUrl').textContent
    );

    const btn = document.querySelector('.btn-copy');

    btn.textContent = 'Copied!';

    setTimeout(() => {
      btn.textContent = 'Copy';
    }, 2000);

  } catch {
    alert('Clipboard copy failed');
  }
}

function updateWebhookUrl() {
  $('webhookUrl').textContent =
    `${window.location.origin}/webhook/github`;
}

// ─────────────────────────────────────────────────────────────
// Refresh
// ─────────────────────────────────────────────────────────────

function refreshAll() {
  const active =
    document
      .querySelector('.tab-content.active')
      ?.id
      ?.replace('tab-', '');

  TAB_LOADERS[active]?.();

  checkServerStatus();
}

// ─────────────────────────────────────────────────────────────
// Init
// ─────────────────────────────────────────────────────────────

updateWebhookUrl();

checkServerStatus();

loadDashboard();

setInterval(checkServerStatus, 30000);