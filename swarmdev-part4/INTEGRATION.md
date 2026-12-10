# SwarmDev Part 4 Integration Contract (`swarmdev-part4`)

This document defines the service boundaries, adapter contracts, authentication rules, real-time proxying, and open alignment decisions between **`swarmdev-part4`** (BFF + Web Frontend) and the upstream SwarmDev services (`swarmdev-part1` Core, `swarmdev-part2` AOL, `swarmdev-part3` Monitoring).

---

## 1. Topology & Isolation Rules

```text
Browser (React SPA)
   |
   | HTTPS + HttpOnly Session Cookie + X-CSRF-Token
   v
SwarmDev BFF (Fastify @ :3004)
   |--- X-Service-Token + X-User-Id ---> swarmdev-core (Part 1 @ :3000)
   |--- X-Service-Token + X-User-Id ---> swarmdev-monitoring (Part 3 @ :3003)
```

Strict isolation rules:
- The browser (`apps/web`) communicates **exclusively** with the BFF over `/api/v1/*`.
- The BFF does **not** access MongoDB, Redis, BullMQ, Kubernetes, or AOL directly.
- Internal service tokens (`CORE_SERVICE_TOKEN`, `MONITORING_SERVICE_TOKEN`), `GITHUB_OAUTH_CLIENT_SECRET`, and `SESSION_SECRET` never leave the BFF process.

---

## 2. Authentication & User-Level Authorization

### Browser -> BFF
1. **GitHub OAuth only**:
   - `GET /api/v1/auth/github` generates an HMAC-signed single-use state token stored in an `HttpOnly`, `SameSite=Lax` cookie (`swarmdev_oauth_state`) and redirects to GitHub OAuth (`read:user user:email`).
   - `GET /api/v1/auth/github/callback` validates `code` and `state` against the signed cookie, exchanges the code at GitHub, fetches `/user` (+ `/user/emails` if email is hidden), calls Core's `syncUser` adapter, creates an opaque server-side session (`SessionStore`), sets `swarmdev_session` (`HttpOnly`, `SameSite=Lax`, `Secure` in production), and redirects to `WEB_ORIGIN/`.
   - **Mock Mode**: When `MOCK_MODE=true` (forbidden when `NODE_ENV=production`), `/api/v1/auth/github` redirects directly to the callback with a mock code that logs in the clearly labeled demo user (`octocat-demo`).
2. **CSRF protection**:
   - Every session generates a server-side `csrfToken` returned by `GET /api/v1/auth/session`.
   - Mutating routes (`POST`, `PATCH`, `PUT`, `DELETE`) require `X-CSRF-Token` matching the session token.
3. **Resource authorization**:
   - Every repository lookup checks `core.getRepository(userId, repositoryId)`.
   - Every agent summary, event list, log list, timeline, and SSE stream checks ownership via `core.authorizeAgentAccess(userId, agentId)` (plus monitoring metadata fallback when `MOCK_MODE=false` is paired with Core's agent ownership record).

---

## 3. BFF-to-Core Contract (`CoreAdapter`)

Implemented in `apps/bff/src/integrations/core/http-core.adapter.ts` using `X-Service-Token` (`CORE_SERVICE_TOKEN`) and `X-User-Id`.

| Operation | Upstream Core Endpoint | Timeout / Retry Policy | Notes |
| --- | --- | --- | --- |
| `syncUser` | `POST /internal/v1/users/sync` | Single attempt, 5s timeout | Creates or updates user identity in Core |
| `getInstallationStatus` | `GET /api/v1/github/installation-status` | Safe GET retry (up to 2 attempts) | Checks GitHub App installation presence |
| `listRepositories` | `GET /api/v1/github/repositories` | Safe GET retry | Scoped to user's `X-User-Id` |
| `getRepository` | Matched from `GET /api/v1/github/repositories` | Safe GET retry | Throws `404` / `403` if inaccessible |
| `createTask` | `POST /api/v1/projects`, `POST /api/v1/projects/:id/repositories`, `POST /api/v1/projects/:id/agents` | **No blind POST retry** on timeout; sends `Idempotency-Key` | Avoids duplicate agent provisioning on network ambiguity |
| `listTasks` | `GET /api/v1/agents` (or project tasks) | Safe GET retry | Scoped by `X-User-Id` |
| `getTask` | `GET /api/v1/agents/:agentId` | Safe GET retry | Enforces owner authorization |
| `authorizeAgentAccess` | `GET /api/v1/agents/:agentId` | Safe GET retry | Returns `TaskSummary` if user owns `agentId`, else `403`/`404` |

### Pagination & Error Format
- Error responses normalized by BFF error handler:
  ```json
  {
    "error": {
      "code": "FORBIDDEN",
      "message": "You do not have permission to access this resource",
      "requestId": "req-123"
    }
  }
  ```
- Pagination shape:
  ```json
  {
    "page": 1,
    "limit": 20,
    "total": 42,
    "totalPages": 3
  }
  ```

---

## 4. BFF-to-Monitoring Contract (`MonitoringAdapter`)

Implemented in `apps/bff/src/integrations/monitoring/http-monitoring.adapter.ts` using `X-Service-Token` (`MONITORING_SERVICE_TOKEN`) and `X-User-Id`.

| Operation | Upstream Monitoring Endpoint | Notes |
| --- | --- | --- |
| `listAgents` | `GET /api/v1/agents` | Supports `status`, `repositoryId`, `taskId`, `from`, `to`, `page`, `limit` |
| `getAgent` | `GET /api/v1/agents/:agentId` | Combined with `GET /api/v1/agents/:agentId/health` when needed |
| `getAgentEvents` | `GET /api/v1/agents/:agentId/events` | Chronological immutable events |
| `getAgentLogs` | `GET /api/v1/agents/:agentId/logs` | Paginated execution logs (`debug`, `info`, `warn`, `error`) |
| `getAgentTimeline` | `GET /api/v1/agents/:agentId/timeline` | Structured timeline items |
| `subscribeAgentStream` | `GET /api/v1/agents/:agentId/logs/stream` | Long-lived SSE proxy with `AbortSignal` cleanup when client disconnects |

---

## 5. BFF-to-AOL Boundary

No direct BFF-to-AOL calls are implemented. Task creation flows `Browser -> BFF -> Core -> AOL`, preserving Core's authoritative validation and queue ownership. `AOL_SERVICE_URL` / `AOL_SERVICE_TOKEN` env fields are reserved as optional placeholders in case future cancel/retry actions require direct AOL mediation.

---

## 6. Environment Variables

See `.env.example` for the complete validated schema:
- Server & origin: `NODE_ENV`, `PORT`, `HOST`, `WEB_ORIGIN`, `BFF_PUBLIC_URL`, `LOG_LEVEL`
- Auth & session: `SESSION_SECRET`, `MOCK_MODE`, `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_OAUTH_CALLBACK_URL`
- Upstreams: `CORE_SERVICE_URL`, `CORE_SERVICE_TOKEN`, `MONITORING_SERVICE_URL`, `MONITORING_SERVICE_TOKEN`, `GITHUB_APP_INSTALL_URL`, `REQUEST_TIMEOUT_MS`

---

## 7. Open Alignment Decisions with Other Repositories

1. **Core `GET /api/v1/agents` list endpoint**: Currently Core exposes `GET /api/v1/projects/:id/agents` and `GET /api/v1/agents/:agentId`; `HttpCoreAdapter.listTasks` gracefully aggregates from projects if a global `/api/v1/agents` listing endpoint is not yet exposed.
2. **Core user settings storage**: Settings preferences (default target branch prefix, log auto-scroll) are currently stored in the BFF session/preferences store (`settings.routes.ts`). Move to Core profile storage if cross-device persistence is required.
3. **Monitoring authorization**: Monitoring accepts `X-User-Id` from trusted services (`X-Service-Token`), while BFF enforces ownership first via Core (`authorizeAgentAccess`) so forged `agentId` queries never reach Monitoring data without user authorization.
