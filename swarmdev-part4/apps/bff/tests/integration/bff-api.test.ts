import { afterEach, describe, expect, it } from 'vitest';
import { buildBffApp } from '../../src/app.js';
import { MockPlatformAdapter } from '../../src/integrations/mock/mock-platform.adapter.js';
import { sessionStore } from '../../src/shared/auth/session.js';
import { extractCookiePair } from '../helpers/cookies.js';

describe('BFF API Endpoints Integration Tests', () => {
  const adapters: MockPlatformAdapter[] = [];

  afterEach(() => {
    sessionStore.clearAll();
    while (adapters.length > 0) adapters.pop()?.dispose();
  });

  async function setupAuthedApp(stepDelayMs = 20) {
    const mockAdapter = new MockPlatformAdapter(stepDelayMs);
    adapters.push(mockAdapter);

    const app = await buildBffApp({
      coreAdapter: mockAdapter,
      monitoringAdapter: mockAdapter,
      oauthExchange: async () => ({
        githubId: 900001,
        githubUsername: 'octocat-demo',
        displayName: 'Octocat Demo',
        avatarUrl: 'https://avatars.githubusercontent.com/u/583231?v=4',
        email: 'octocat@swarmdev.local',
      }),
    });

    const init = await app.inject({ method: 'GET', url: '/api/v1/auth/github' });
    const stateCookie = extractCookiePair(init.headers['set-cookie'], 'swarmdev_oauth_state');
    const state = new URL(init.headers.location as string, 'http://localhost:3004').searchParams.get(
      'state'
    )!;

    const cb = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/github/callback?code=demo&state=${state}`,
      headers: { cookie: stateCookie },
    });
    const sessionCookie = extractCookiePair(cb.headers['set-cookie'], 'swarmdev_sid');
    const sessRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { cookie: sessionCookie },
    });
    const { csrfToken } = sessRes.json<{ csrfToken: string }>();

    return { app, sessionCookie, csrfToken };
  }

  it('rejects unauthenticated requests to protected endpoints with 401', async () => {
    const mockAdapter = new MockPlatformAdapter(50);
    adapters.push(mockAdapter);
    const app = await buildBffApp({ coreAdapter: mockAdapter, monitoringAdapter: mockAdapter });

    for (const url of [
      '/api/v1/dashboard',
      '/api/v1/repositories',
      '/api/v1/tasks',
      '/api/v1/agents',
      '/api/v1/settings',
    ]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(401);
    }

    const postRes = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      payload: { repositoryId: 'repo_mock_api', title: 'Test', description: 'Valid test text' },
    });
    expect(postRes.statusCode).toBe(401);

    await app.close();
  });

  it('serves dashboard, repositories, validation errors, task lifecycle, monitoring views, and settings', async () => {
    const { app, sessionCookie, csrfToken } = await setupAuthedApp(15);

    const dashboardRes = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard',
      headers: { cookie: sessionCookie },
    });
    expect(dashboardRes.statusCode).toBe(200);
    const dashboardBody = dashboardRes.json<{
      stats: { totalTasks: number };
      repositories: unknown[];
    }>();
    expect(dashboardBody.stats.totalTasks).toBeGreaterThanOrEqual(2);
    expect(dashboardBody.repositories.length).toBeGreaterThanOrEqual(2);

    const reposRes = await app.inject({
      method: 'GET',
      url: '/api/v1/repositories?search=gateway',
      headers: { cookie: sessionCookie },
    });
    expect(reposRes.statusCode).toBe(200);
    expect(reposRes.json<{ repositories: Array<{ fullName: string }> }>().repositories[0]?.fullName).toContain(
      'gateway'
    );

    // Reject task creation without CSRF
    const missingCsrf = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: { cookie: sessionCookie },
      payload: {
        repositoryId: 'repo_mock_auth',
        title: 'Add metrics endpoint',
        description: 'Add operational metrics endpoint with request count summary.',
      },
    });
    expect(missingCsrf.statusCode).toBe(403);

    // Reject invalid payload with 400
    const invalidPayload = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: { cookie: sessionCookie, 'x-csrf-token': csrfToken },
      payload: {
        repositoryId: 'repo_mock_auth',
        title: 'x',
        description: 'short',
      },
    });
    expect(invalidPayload.statusCode).toBe(400);

    // Valid task creation returns 202 and progresses to COMPLETED
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: {
        cookie: sessionCookie,
        'x-csrf-token': csrfToken,
        'idempotency-key': 'task-idem-1',
      },
      payload: {
        repositoryId: 'repo_mock_auth',
        title: 'Fix auth timeout handling',
        description: 'Ensure token refresh timeout resets timer and emits metrics.',
        taskType: 'PROMPT',
      },
    });
    expect(createRes.statusCode).toBe(202);
    const { task } = createRes.json<{ task: { agentId: string; taskId: string } }>();
    expect(task.agentId).toBeTruthy();

    // Wait for fast mock simulation (~15ms * 10 steps = 150ms)
    await new Promise((r) => setTimeout(r, 260));

    const agentRes = await app.inject({
      method: 'GET',
      url: `/api/v1/agents/${task.agentId}`,
      headers: { cookie: sessionCookie },
    });
    expect(agentRes.statusCode).toBe(200);
    const agentBody = agentRes.json<{
      agent: { currentStatus: string; pullRequestUrl?: string };
    }>();
    expect(agentBody.agent.currentStatus).toBe('COMPLETED');
    expect(agentBody.agent.pullRequestUrl).toContain('/pull/');

    const [eventsRes, logsRes, timelineRes] = await Promise.all([
      app.inject({
        method: 'GET',
        url: `/api/v1/agents/${task.agentId}/events`,
        headers: { cookie: sessionCookie },
      }),
      app.inject({
        method: 'GET',
        url: `/api/v1/agents/${task.agentId}/logs`,
        headers: { cookie: sessionCookie },
      }),
      app.inject({
        method: 'GET',
        url: `/api/v1/agents/${task.agentId}/timeline`,
        headers: { cookie: sessionCookie },
      }),
    ]);

    expect(eventsRes.statusCode).toBe(200);
    expect(eventsRes.json<{ events: unknown[] }>().events.length).toBeGreaterThanOrEqual(8);
    expect(logsRes.statusCode).toBe(200);
    expect(logsRes.json<{ logs: unknown[] }>().logs.length).toBeGreaterThanOrEqual(5);
    expect(timelineRes.statusCode).toBe(200);
    expect(timelineRes.json<{ timeline: unknown[] }>().timeline.length).toBeGreaterThanOrEqual(8);

    // Settings read & patch
    const settingsPatch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      headers: { cookie: sessionCookie, 'x-csrf-token': csrfToken },
      payload: { autoScrollLogs: false, defaultBaseBranch: 'develop' },
    });
    expect(settingsPatch.statusCode).toBe(200);
    expect(
      settingsPatch.json<{ preferences: { defaultBaseBranch: string } }>().preferences
        .defaultBaseBranch
    ).toBe('develop');

    await app.close();
  });
});
