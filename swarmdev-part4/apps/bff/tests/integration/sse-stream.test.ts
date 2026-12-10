import { afterEach, describe, expect, it } from 'vitest';
import { buildBffApp } from '../../src/app.js';
import { MockPlatformAdapter } from '../../src/integrations/mock/mock-platform.adapter.js';
import { sessionStore } from '../../src/shared/auth/session.js';
import { extractCookiePair } from '../helpers/cookies.js';

describe('BFF SSE Real-Time Stream Integration Tests', () => {
  const adapters: MockPlatformAdapter[] = [];

  afterEach(() => {
    sessionStore.clearAll();
    while (adapters.length > 0) adapters.pop()?.dispose();
  });

  it('requires auth, forwards live SSE events, and aborts upstream subscription on disconnect', async () => {
    let abortSignalAborted = false;
    const mockAdapter = new MockPlatformAdapter(25);
    adapters.push(mockAdapter);

    const origSubscribe = mockAdapter.subscribeAgentStream.bind(mockAdapter);
    const instrumentedAdapter = Object.create(mockAdapter) as MockPlatformAdapter;
    instrumentedAdapter.subscribeAgentStream = async (userId, agentId, options) => {
      options.signal.addEventListener('abort', () => {
        abortSignalAborted = true;
      });
      return origSubscribe(userId, agentId, options);
    };

    const app = await buildBffApp({
      coreAdapter: mockAdapter,
      monitoringAdapter: instrumentedAdapter,
      oauthExchange: async () => ({
        githubId: 900001,
        githubUsername: 'octocat-demo',
        displayName: 'Octocat Demo',
        avatarUrl: '',
        email: null,
      }),
    });

    const address = await app.listen({ port: 0, host: '127.0.0.1' });

    // 1. Unauthenticated stream request fails with 401
    const unauthRes = await fetch(`${address}/api/v1/agents/agent_demo_running/stream`);
    expect(unauthRes.status).toBe(401);

    // 2. Authenticate session
    const init = await app.inject({ method: 'GET', url: '/api/v1/auth/github' });
    const stateCookie = extractCookiePair(init.headers['set-cookie'], 'swarmdev_oauth_state');
    const state = new URL(init.headers.location as string, 'http://localhost:3004').searchParams.get(
      'state'
    )!;
    const cb = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/github/callback?code=sse&state=${state}`,
      headers: { cookie: stateCookie },
    });
    const sessionCookie = extractCookiePair(cb.headers['set-cookie'], 'swarmdev_sid');
    const sess = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { cookie: sessionCookie },
    });
    const { csrfToken } = sess.json<{ csrfToken: string }>();

    // 3. Create task so live lifecycle events emit
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: { cookie: sessionCookie, 'x-csrf-token': csrfToken },
      payload: {
        repositoryId: 'repo_mock_auth',
        title: 'Stream live agent events',
        description: 'Verify SSE stream forwards events in real time.',
      },
    });
    expect(createRes.statusCode).toBe(202);
    const { task } = createRes.json<{ task: { agentId: string } }>();

    // 4. Open SSE stream and read initial + simulated chunks
    const clientAbort = new AbortController();
    const sseRes = await fetch(`${address}/api/v1/agents/${task.agentId}/stream`, {
      headers: { cookie: sessionCookie },
      signal: clientAbort.signal,
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let collected = '';

    const readUntil = Date.now() + 2000;
    while (Date.now() < readUntil) {
      const { value, done } = await reader.read();
      if (done) break;
      collected += decoder.decode(value, { stream: true });
      if (collected.includes('event: AGENT_PROVISIONING') || collected.includes('event: AGENT_STARTED')) {
        break;
      }
    }

    expect(collected).toContain('event: connected');
    expect(collected).toContain('AGENT_');

    // 5. Disconnect client and ensure upstream abort controller fires
    clientAbort.abort();
    await reader.cancel().catch(() => {});
    await new Promise((r) => setTimeout(r, 80));
    expect(abortSignalAborted).toBe(true);

    await app.close();
  });
});
