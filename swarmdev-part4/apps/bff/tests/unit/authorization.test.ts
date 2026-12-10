import { afterEach, describe, expect, it } from 'vitest';
import { buildBffApp } from '../../src/app.js';
import { MockPlatformAdapter } from '../../src/integrations/mock/mock-platform.adapter.js';
import { sessionStore } from '../../src/shared/auth/session.js';
import { extractCookiePair } from '../helpers/cookies.js';

describe('User-Level Resource Authorization Tests', () => {
  const createdAdapters: MockPlatformAdapter[] = [];

  afterEach(() => {
    sessionStore.clearAll();
    while (createdAdapters.length > 0) {
      createdAdapters.pop()?.dispose();
    }
  });

  async function loginAs(
    app: Awaited<ReturnType<typeof buildBffApp>>,
    profile: { githubId: number; githubUsername: string }
  ) {
    const init = await app.inject({ method: 'GET', url: '/api/v1/auth/github' });
    const stateCookie = extractCookiePair(init.headers['set-cookie'], 'swarmdev_oauth_state');
    const location = new URL(init.headers.location as string, 'http://localhost:3004');
    const state = location.searchParams.get('state')!;

    const cb = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/github/callback?code=code_${profile.githubUsername}&state=${state}`,
      headers: { cookie: stateCookie },
    });
    const sessionCookie = extractCookiePair(cb.headers['set-cookie'], 'swarmdev_sid');
    const sess = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { cookie: sessionCookie },
    });
    const body = sess.json<{ csrfToken: string; user: { id: string } }>();
    return { sessionCookie, csrfToken: body.csrfToken, userId: body.user.id };
  }

  it('prevents User Bob from viewing User Alice task or subscribing to her agent execution', async () => {
    const mockAdapter = new MockPlatformAdapter(20);
    createdAdapters.push(mockAdapter);

    const app = await buildBffApp({
      coreAdapter: mockAdapter,
      monitoringAdapter: mockAdapter,
      oauthExchange: async (code) => {
        if (code.includes('alice')) {
          return {
            githubId: 7001,
            githubUsername: 'alice',
            displayName: 'Alice',
            avatarUrl: '',
            email: null,
          };
        }
        return {
          githubId: 7002,
          githubUsername: 'bob',
          displayName: 'Bob',
          avatarUrl: '',
          email: null,
        };
      },
    });

    const alice = await loginAs(app, { githubId: 7001, githubUsername: 'alice' });
    const bob = await loginAs(app, { githubId: 7002, githubUsername: 'bob' });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: {
        cookie: alice.sessionCookie,
        'x-csrf-token': alice.csrfToken,
      },
      payload: {
        repositoryId: 'repo_mock_auth',
        title: 'Alice private task',
        description: 'Implement secret rotation check on gateway.',
      },
    });
    expect(createRes.statusCode).toBe(202);
    const { task } = createRes.json<{ task: { taskId: string; agentId: string } }>();

    // Alice can access her own execution summary, events, logs, and timeline
    const aliceAgent = await app.inject({
      method: 'GET',
      url: `/api/v1/agents/${task.agentId}`,
      headers: { cookie: alice.sessionCookie },
    });
    expect(aliceAgent.statusCode).toBe(200);

    // Bob MUST receive 403 Forbidden across task, execution summary, events, logs, timeline, and stream
    const bobTask = await app.inject({
      method: 'GET',
      url: `/api/v1/tasks/${task.taskId}`,
      headers: { cookie: bob.sessionCookie },
    });
    expect(bobTask.statusCode).toBe(403);

    for (const path of [
      `/api/v1/agents/${task.agentId}`,
      `/api/v1/agents/${task.agentId}/events`,
      `/api/v1/agents/${task.agentId}/logs`,
      `/api/v1/agents/${task.agentId}/timeline`,
      `/api/v1/agents/${task.agentId}/stream`,
    ]) {
      const res = await app.inject({
        method: 'GET',
        url: path,
        headers: { cookie: bob.sessionCookie },
      });
      expect(res.statusCode).toBe(403);
    }

    await app.close();
  });
});
