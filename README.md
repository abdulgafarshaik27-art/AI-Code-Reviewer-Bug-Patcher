# ⬡ GitGuard AI — Automated PR Sentinel

> An internal tool that listens for GitHub PR events, analyzes code diffs with Claude AI, and posts review comments automatically.

---

## 🚀 Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
```bash
cp .env.example .env
```

Edit `.env` and fill in:
| Variable | Description |
|---|---|
| `GITHUB_TOKEN` | GitHub Personal Access Token (needs `repo` scope) |
| `GITHUB_WEBHOOK_SECRET` | Random secret string you choose for webhook validation |
| `ANTHROPIC_API_KEY` | Claude API key from [console.anthropic.com](https://console.anthropic.com) |

### 3. Start the server
```bash
npm run dev       # Development (auto-restart)
npm start         # Production
```

### 4. Expose to internet (for GitHub webhooks)
```bash
npx ngrok http 3000
```
Copy the HTTPS URL from ngrok output.

### 5. Add GitHub Webhook
1. Go to your GitHub repo → **Settings → Webhooks → Add webhook**
2. **Payload URL:** `https://your-ngrok-url.ngrok.io/webhook/github`
3. **Content type:** `application/json`
4. **Secret:** Your `GITHUB_WEBHOOK_SECRET`
5. **Events:** Select "Pull requests"
6. Click **Add webhook**

### 6. Test it!
Open a pull request — GitGuard AI will analyze it and post a review comment within seconds.

---

## 📁 Project Structure

```
gitguard-ai/
├── src/
│   ├── server.js                  # Express app entry point
│   ├── database.js                # SQLite DB (reviews, settings, events)
│   ├── webhook/
│   │   ├── webhookHandler.js      # GitHub webhook receiver + signature validation
│   │   └── prProcessor.js        # Orchestrates the full review pipeline
│   ├── github/
│   │   ├── diffFetcher.js         # Fetches PR diffs via Octokit SDK
│   │   └── commentPoster.js      # Posts review comments to GitHub
│   ├── ai/
│   │   └── codeAnalyzer.js       # Claude AI analysis + prompt engineering
│   └── dashboard/
│       └── dashboardRouter.js    # REST API for the dashboard
├── public/
│   ├── index.html                 # Dashboard UI
│   ├── css/dashboard.css
│   └── js/dashboard.js
├── tests/
│   └── test-webhook.js           # Integration test suite
├── data/                          # SQLite DB (auto-created)
├── .env.example
└── package.json
```

---

## 🧪 Running Tests

```bash
# Start server first, then:
npm test

# Or with environment:
ANTHROPIC_API_KEY=sk-... GITHUB_WEBHOOK_SECRET=mysecret npm test
```

---

## 📊 Dashboard

Open **http://localhost:3000** to access:

- **Dashboard** — Stats overview, recent reviews, severity breakdown
- **Reviews** — Full history of all PR reviews with filtering
- **Repositories** — Per-repo settings (strict mode, checks to run, severity threshold)
- **Test Review** — Test the AI engine by pasting a diff directly
- **Setup Guide** — Step-by-step integration walkthrough

---

## 🔧 Dashboard API

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/health` | Server health check |
| `GET` | `/webhook/ping` | Webhook listener status |
| `POST` | `/webhook/github` | GitHub webhook receiver |
| `GET` | `/api/stats` | Dashboard statistics |
| `GET` | `/api/reviews` | Review history (paginated) |
| `GET` | `/api/repos` | All repo settings |
| `POST` | `/api/repos` | Create/update repo settings |
| `POST` | `/api/test-review` | Trigger manual AI review |

---

## 🏗️ Week-by-Week Implementation

| Week | Goal | Status |
|---|---|---|
| Week 1 | Webhook listener with signature verification | ✅ |
| Week 2 | Diff fetching with Octokit + token-efficient preprocessing | ✅ |
| Week 3 | AI review with Claude + automated GitHub comment posting | ✅ |
| Week 4 | Dashboard with history, per-repo settings, test interface | ✅ |

---

## 🔒 Security Notes

- All GitHub webhook requests are validated using HMAC-SHA256 signature verification
- Set `GITHUB_WEBHOOK_SECRET` in production — without it, the server warns but still processes (dev-friendly)
- GitHub token should have minimal required scope (`repo` for private repos, `public_repo` for public)
- SQLite database is stored locally in `./data/` — back it up if running in production

---

## 📝 Sample AI Output

When GitGuard finds issues, it posts a GitHub review comment like:

```markdown
# 🤖 GitGuard AI — Code Review

> ❌ REQUEST CHANGES | Found 2 issues in auth changes

## 🔍 Issues Found (2)

### 🔴 CRITICAL Severity

<details>
<summary>🔒 SQL Injection Vulnerability — `src/auth/login.js` (line ~12)</summary>

**Problem:** User input is directly interpolated into SQL query string...

**✅ Suggested Fix:**
```js
const user = await db.query(
  'SELECT * FROM users WHERE username = $1',
  [username]
);
```
</details>
```

---

Built for Zaalima Development Pvt. Ltd. — Internal AI Portfolio Project 4
