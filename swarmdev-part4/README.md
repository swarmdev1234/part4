# SwarmDev Part 4 — BFF & Frontend (`swarmdev-part4`)

User-facing web application and Backend-for-Frontend (BFF) for **SwarmDev**, an autonomous software engineering platform.

> Strictly isolated from `swarmdev-part1` (Core), `swarmdev-part2` (AOL), and `swarmdev-part3` (Monitoring). Talks to Core and Monitoring exclusively through authenticated HTTP adapters, or runs standalone in `MOCK_MODE=true`.

## Features Implemented

- **Authentication (GitHub OAuth Only)**:
  - HMAC-signed single-use OAuth `state` validation via `HttpOnly` cookie.
  - Opaque server-side sessions with `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookies.
  - Per-session `X-CSRF-Token` enforcement on all mutating BFF routes.
  - Zero tokens or client secrets exposed to `localStorage` or browser state.
- **Standalone Demo Mode (`MOCK_MODE=true`)**:
  - Instant mock GitHub sign-in banner clearly labeled as demo mode.
  - Pre-seeded repositories, pull requests, failed/completed historical runs, and a live 10-stage simulated execution lifecycle streaming over SSE (`AGENT_CREATED` -> `AGENT_PROVISIONING` -> `AGENT_STARTED` -> `REPOSITORY_CLONED` -> `BRANCH_CREATED` -> `TESTS_COMPLETED` -> `CODE_CHANGES_COMMITTED` -> `PULL_REQUEST_CREATED` -> `AGENT_COMPLETED`).
- **Pages**:
  - **Dashboard** (`/`) — task stats, success rate (when data exists), active/recent executions, recent PRs, activity feed, primary **Create New Task** CTA.
  - **Repositories** (`/repositories`) — GitHub App connection banner, search & connected filter, language/branch metadata, direct **Create Task** launch.
  - **New Task** (`/tasks/new`) — Zod-validated form (repository, title, description, task type `PROMPT` / `GITHUB_ISSUE` / `CUSTOM`, issue number, base/target branches, extra instructions) with duplicate-submit protection.
  - **Agent Executions** (`/executions`) — paginated execution table with status, repository, and date-range filters.
  - **Execution Details** (`/executions/:agentId`) — overview metrics, event-driven Progress Stepper, live status/progress bar, Pull Request card, safe error details, live SSE Log Viewer (pause/resume, auto-scroll, severity filter, payload inspect), and expandable Event Timeline.
  - **Settings** (`/settings`) — GitHub identity, GitHub App status & installation link, session logout, UI preferences.
- **OpenAPI Docs**: Served by Fastify at `GET /docs`.

## Project Structure

```text
swarmdev-part4/
├── apps/
│   ├── bff/
│   │   ├── src/
│   │   │   ├── config/          # Validated env config
│   │   │   ├── integrations/    # CoreAdapter, MonitoringAdapter, MockPlatformAdapter
│   │   │   ├── modules/         # auth, dashboard, repositories, tasks, agents, settings, health
│   │   │   ├── shared/          # Fastify errors, logger, HTTP client, sessions, CSRF middleware
│   │   │   ├── app.ts           # buildBffApp()
│   │   │   └── server.ts        # HTTP entrypoint
│   │   ├── tests/               # unit & integration tests (Vitest)
│   │   └── Dockerfile
│   └── web/
│       ├── src/
│       │   ├── app/             # Layout, AppRoutes, App
│       │   ├── components/      # ui primitives, StatusBadge, EmptyState
│       │   ├── features/        # auth, dashboard, repositories, tasks, agents, settings
│       │   └── lib/             # apiClient, Zustand store, utils
│       ├── tests/               # component & full E2E demo flow tests
│       ├── Dockerfile
│       └── nginx.conf
├── packages/
│   └── contracts/               # Shared Zod schemas & TypeScript API contracts
├── scripts/
│   └── dev.mjs                  # Runs BFF + Vite web dev server together
├── docker-compose.yml
├── .env.example
├── INTEGRATION.md
└── README.md
```

## Quick Start (Local Development with Mock Mode)

1. Install dependencies from `swarmdev-part4/`:
   ```bash
   cd swarmdev-part4
   npm install
   ```
2. Ensure `.env` exists (defaults to `MOCK_MODE=true` for standalone demo):
   ```bash
   cp .env.example .env
   ```
3. Run both BFF (`:3004`) and React frontend (`:5173`):
   ```bash
   npm run dev
   ```
4. Open http://localhost:5173 and click **Continue with Mock GitHub (octocat-demo)**.

## Connecting to Real SwarmDev Services (`part1` & `part3`)

1. Set up a GitHub OAuth App with Authorization callback URL:
   - `http://localhost:5173/api/v1/auth/github/callback` (in dev Vite proxy) or your production `BFF_PUBLIC_URL/api/v1/auth/github/callback`.
2. Update `.env`:
   ```env
   NODE_ENV=development
   MOCK_MODE=false
   GITHUB_OAUTH_CLIENT_ID=<your-oauth-client-id>
   GITHUB_OAUTH_CLIENT_SECRET=<your-oauth-client-secret>
   GITHUB_OAUTH_CALLBACK_URL=http://localhost:5173/api/v1/auth/github/callback
   SESSION_SECRET=<at-least-32-character-random-secret>
   CORE_SERVICE_URL=http://127.0.0.1:3000
   CORE_SERVICE_TOKEN=<core-internal-service-token>
   MONITORING_SERVICE_URL=http://127.0.0.1:3003
   MONITORING_SERVICE_TOKEN=<monitoring-internal-service-token>
   ```
3. Restart `npm run dev`. Note: `MOCK_MODE=true` is rejected at startup whenever `NODE_ENV=production`.

## Running with Docker Compose

```bash
cd swarmdev-part4
docker compose up --build
```
- Web UI: http://localhost:8080
- BFF API & Docs: http://localhost:3004/docs

## Scripts & Testing

```bash
# Type-check contracts, BFF, and web app
npm run typecheck

# Production build across all workspaces
npm run build

# Run all BFF + Frontend + E2E tests
npm test
```

## Example API Requests (BFF)

```bash
# Check health
curl http://127.0.0.1:3004/health

# Check session
curl -i http://127.0.0.1:3004/api/v1/auth/session

# Create task (requires authenticated session cookie + X-CSRF-Token)
curl -X POST http://127.0.0.1:3004/api/v1/tasks \
  -H "Content-Type: application/json" \
  -H "X-CSRF-Token: <csrf-token>" \
  -b cookies.txt \
  -d '{
    "repositoryId": "repo_mock_auth",
    "title": "Fix OAuth session expiration handling",
    "description": "Ensure expired sessions return HTTP 401 cleanly and clear stale cookies.",
    "taskType": "PROMPT"
  }'
```
