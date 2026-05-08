/**
 * GitGuard AI — Database Layer
 * Uses lowdb (pure JSON, no native compilation needed)
 * Data stored in ./data/gitguard.json
 */

const { LowSync } = require('lowdb');
const { JSONFileSync } = require('lowdb/node');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, '../data');
const DB_PATH = path.join(DATA_DIR, 'gitguard.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const defaultData = {
  reviews: [],
  repo_settings: [],
  webhook_events: [],
  _meta: { version: 1, created: new Date().toISOString() }
};

let db;

function getDb() {
  if (!db) {
    const adapter = new JSONFileSync(DB_PATH);
    db = new LowSync(adapter, defaultData);
    db.read();
    if (!db.data.reviews) db.data.reviews = [];
    if (!db.data.repo_settings) db.data.repo_settings = [];
    if (!db.data.webhook_events) db.data.webhook_events = [];
    db.write();
  }
  return db;
}

function initDatabase() {
  const database = getDb();
  console.log('[DB] Database initialized at:', DB_PATH);
  return database;
}

function nextId(arr) {
  if (!arr.length) return 1;
  return Math.max(...arr.map(r => r.id || 0)) + 1;
}

function saveReview(data) {
  const database = getDb();
  const review = {
    id: nextId(database.data.reviews),
    repo_full_name: data.repo_full_name || '',
    pr_number: data.pr_number || 0,
    pr_title: data.pr_title || '',
    pr_author: data.pr_author || '',
    pr_url: data.pr_url || '',
    diff_size: data.diff_size || 0,
    files_changed: data.files_changed || 0,
    issues_found: data.issues_found || 0,
    severity: data.severity || 'none',
    review_comment: data.review_comment || '',
    ai_model: data.ai_model || 'claude-sonnet',
    processing_time_ms: data.processing_time_ms || 0,
    status: data.status || 'completed',
    created_at: new Date().toISOString()
  };
  database.data.reviews.unshift(review);
  database.write();
  return review.id;
}

function getReviews(limit = 50, offset = 0, repoFilter = null) {
  const database = getDb();
  let reviews = database.data.reviews;
  if (repoFilter) {
    reviews = reviews.filter(r => r.repo_full_name === repoFilter);
  }
  return reviews.slice(offset, offset + limit).map(r => ({
    ...r,
    created_at_formatted: new Date(r.created_at).toLocaleString()
  }));
}

function getReviewStats() {
  const database = getDb();
  const reviews = database.data.reviews;
  const today = new Date().toDateString();

  const totalIssues = reviews.reduce((sum, r) => sum + (r.issues_found || 0), 0);
  const completed = reviews.filter(r => r.status === 'completed');
  const avgTime = completed.length
    ? completed.reduce((sum, r) => sum + (r.processing_time_ms || 0), 0) / completed.length
    : 0;

  const repoCounts = {};
  reviews.forEach(r => { repoCounts[r.repo_full_name] = (repoCounts[r.repo_full_name] || 0) + 1; });
  const byRepo = Object.entries(repoCounts)
    .map(([repo_full_name, count]) => ({ repo_full_name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const sevCounts = {};
  reviews.forEach(r => { sevCounts[r.severity] = (sevCounts[r.severity] || 0) + 1; });
  const bySeverity = Object.entries(sevCounts)
    .map(([severity, count]) => ({ severity, count }));

  return {
    total: reviews.length,
    today: reviews.filter(r => new Date(r.created_at).toDateString() === today).length,
    issues: totalIssues,
    avgTime,
    byRepo,
    bySeverity
  };
}

function getRepoSettings(repoFullName) {
  const database = getDb();
  return database.data.repo_settings.find(r => r.repo_full_name === repoFullName) || null;
}

function upsertRepoSettings(repoFullName, settings) {
  const database = getDb();
  const idx = database.data.repo_settings.findIndex(r => r.repo_full_name === repoFullName);

  if (idx >= 0) {
    database.data.repo_settings[idx] = {
      ...database.data.repo_settings[idx],
      ...settings,
      repo_full_name: repoFullName,
      updated_at: new Date().toISOString()
    };
  } else {
    database.data.repo_settings.push({
      id: nextId(database.data.repo_settings),
      repo_full_name: repoFullName,
      strict_mode: 0,
      ignore_styling: 0,
      ignore_tests: 0,
      check_security: 1,
      check_performance: 1,
      check_bugs: 1,
      min_severity: 'low',
      is_active: 1,
      ...settings,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });
  }

  database.write();
}

function getAllRepoSettings() {
  const database = getDb();
  return [...database.data.repo_settings].sort((a, b) =>
    new Date(b.updated_at) - new Date(a.updated_at)
  );
}

function logWebhookEvent(data) {
  const database = getDb();
  const event = {
    id: nextId(database.data.webhook_events),
    event_type: data.event_type || '',
    repo_full_name: data.repo_full_name || '',
    payload_summary: data.payload_summary || '',
    processed: data.processed ? 1 : 0,
    error_message: data.error_message || null,
    received_at: new Date().toISOString()
  };
  database.data.webhook_events.unshift(event);
  if (database.data.webhook_events.length > 500) {
    database.data.webhook_events = database.data.webhook_events.slice(0, 500);
  }
  database.write();
  return event.id;
}

module.exports = {
  getDb, initDatabase, saveReview, getReviews, getReviewStats,
  getRepoSettings, upsertRepoSettings, getAllRepoSettings, logWebhookEvent
};
