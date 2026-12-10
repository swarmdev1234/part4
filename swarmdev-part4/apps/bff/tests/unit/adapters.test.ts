import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpCoreAdapter } from '../../src/integrations/core/http-core.adapter.js';
import { HttpMonitoringAdapter } from '../../src/integrations/monitoring/http-monitoring.adapter.js';
import { BffError } from '../../src/shared/errors/app-error.js';
import { httpJsonRequest } from '../../src/shared/http/http-client.js';

describe('HTTP Client & Upstream Adapters Unit Tests', () => {
  let server: http.Server;
  let baseUrl = '';
  let postCallCount = 0;
  let getRetryAttempts = 0;
  let lastSeenHeaders: http.IncomingHttpHeaders = {};

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      lastSeenHeaders = req.headers;

      if (req.url === '/slow-post' && req.method === 'POST') {
        postCallCount += 1;
        setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
          }
        }, 300);
        return;
      }

      if (req.url === '/flaky-get' && req.method === 'GET') {
        getRetryAttempts += 1;
        if (getRetryAttempts === 1) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Transient bad gateway' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ recovered: true }));
        return;
      }

      if (req.url === '/unauth') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Bad token' }));
        return;
      }

      if (req.url === '/api/v1/github/repositories') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            repositories: [
              {
                _id: 'repo_1',
                githubRepositoryId: 777,
                owner: 'acme',
                name: 'api',
                fullName: 'acme/api',
                defaultBranch: 'main',
                installationId: 12,
                private: true,
              },
            ],
          })
        );
        return;
      }

      if (req.url === '/api/v1/projects' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            projects: [{ _id: 'proj_1', name: 'acme/api', description: 'API', ownerUserId: 'u1' }],
          })
        );
        return;
      }

      if (req.url === '/api/v1/projects/proj_1/repositories' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ repositories: [{ _id: 'repo_1' }] }));
        return;
      }

      if (req.url === '/api/v1/projects/proj_1/agents' && req.method === 'POST') {
        postCallCount += 1;
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            execution: {
              _id: 'exec_1',
              agentId: 'agent_real_1',
              executionId: 'exec_1',
              projectId: 'proj_1',
              repositoryId: 'repo_1',
              task: { type: 'PROMPT', description: 'Fix bug' },
              git: { baseBranch: 'main', targetBranch: 'swarmdev/fix' },
              status: 'CREATED',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          })
        );
        return;
      }

      if (req.url?.startsWith('/api/v1/agents?')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            agents: [
              {
                agentId: 'agent_real_1',
                currentStatus: 'RUNNING',
                progress: 40,
                latestMessage: 'Editing auth middleware',
                latestSeverity: 'info',
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:10.000Z',
              },
            ],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          })
        );
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not found' }));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('does not blindly retry POST requests on timeout and throws UPSTREAM_TIMEOUT', async () => {
    postCallCount = 0;
    await expect(
      httpJsonRequest(`${baseUrl}/slow-post`, {
        method: 'POST',
        body: { title: 'Test' },
        timeoutMs: 60,
        retries: 3, // Even if passed, POST must execute only once
      })
    ).rejects.toMatchObject({
      code: 'UPSTREAM_TIMEOUT',
      statusCode: 504,
    });

    expect(postCallCount).toBe(1);
  });

  it('retries safe GET requests once on transient 5xx and maps upstream 401 to 502 BffError', async () => {
    getRetryAttempts = 0;
    const ok = await httpJsonRequest<{ recovered: boolean }>(`${baseUrl}/flaky-get`, {
      method: 'GET',
      retries: 1,
    });
    expect(ok).toEqual({ recovered: true });
    expect(getRetryAttempts).toBe(2);

    try {
      await httpJsonRequest(`${baseUrl}/unauth`, { method: 'GET' });
      expect.unreachable('Expected BffError');
    } catch (err) {
      expect(err).toBeInstanceOf(BffError);
      expect((err as BffError).code).toBe('AUTHENTICATION_ERROR');
      expect((err as BffError).statusCode).toBe(502);
    }
  });

  it('HttpCoreAdapter sends service auth headers and deduplicates createTask via Idempotency-Key', async () => {
    postCallCount = 0;
    const core = new HttpCoreAdapter(baseUrl, 'secret-core-token');

    const input = {
      repositoryId: 'repo_1',
      title: 'Fix timeout',
      description: 'Investigate auth session timeout handling in API.',
      taskType: 'PROMPT' as const,
    };

    const first = await core.createTask('user_123', input, {
      idempotencyKey: 'idem-abc-1',
      correlationId: 'corr-99',
    });
    expect(lastSeenHeaders['x-service-token']).toBe('secret-core-token');
    expect(lastSeenHeaders['x-user-id']).toBe('user_123');

    const second = await core.createTask('user_123', input, {
      idempotencyKey: 'idem-abc-1',
      correlationId: 'corr-100',
    });
    expect(second.agentId).toBe(first.agentId);
    expect(postCallCount).toBe(1);
  });

  it('HttpMonitoringAdapter sends X-Service-Token and X-User-Id and maps summary', async () => {
    const monitoring = new HttpMonitoringAdapter(baseUrl, 'secret-mon-token');
    const result = await monitoring.listAgents('user_123', { page: 1, limit: 20 });

    expect(lastSeenHeaders['x-service-token']).toBe('secret-mon-token');
    expect(lastSeenHeaders['x-user-id']).toBe('user_123');
    expect(result.agents).toHaveLength(1);
    expect(result.agents[0]?.agentId).toBe('agent_real_1');
  });
});
