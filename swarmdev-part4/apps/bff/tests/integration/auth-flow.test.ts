import { afterEach, describe, expect, it } from 'vitest';
import { buildBffApp } from '../../src/app.js';
import { MockPlatformAdapter } from '../../src/integrations/mock/mock-platform.adapter.js';
import { sessionStore } from '../../src/shared/auth/session.js';
import { extractCookiePair } from '../helpers/cookies.js';

describe('BFF GitHub OAuth & Session Integration Tests', () => {
  const adapters: MockPlatformAdapter[] = [];

  afterEach(() => {
    sessionStore.clearAll();
    while (adapters.length > 0) adapters.pop()?.dispose();
  });

  it('completes OAuth redirect -> state verification -> session cookie -> session check -> logout', async () => {
    const mockAdapter = new MockPlatformAdapter(50);
    adapters.push(mockAdapter);

    const app = await buildBffApp({
      coreAdapter: mockAdapter,
      monitoringAdapter: mockAdapter,
      oauthExchange: async (code) => {
        expect(code).toBe('oauth_code_123');
        return {
          githubId: 900001,
          githubUsername: 'octocat-demo',
          displayName: 'Octocat Demo',
          avatarUrl: 'https://avatars.githubusercontent.com/u/583231?v=4',
          email: 'octocat@swarmdev.local',
        };
      },
    });

    // Unauthenticated session returns authenticated=false
    const anonSess = await app.inject({ method: 'GET', url: '/api/v1/auth/session' });
    expect(anonSess.statusCode).toBe(200);
    expect(anonSess.json()).toMatchObject({
      authenticated: false,
      user: null,
    });

    // Step 1: OAuth init
    const initRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/github?returnTo=/executions',
    });
    expect(initRes.statusCode).toBe(302);
    const stateCookie = extractCookiePair(initRes.headers['set-cookie'], 'swarmdev_oauth_state');
    const redirectLocation = new URL(initRes.headers.location as string, 'http://localhost:3004');
    const state = redirectLocation.searchParams.get('state')!;
    expect(state).toBeTruthy();

    // Tampered state should be rejected with 403 CSRF_ERROR
    const badStateRes = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/github/callback?code=oauth_code_123&state=forged_state`,
      headers: { cookie: stateCookie },
    });
    expect(badStateRes.statusCode).toBe(403);

    // Valid callback establishes signed HTTP-only session cookie
    const cbRes = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/github/callback?code=oauth_code_123&state=${state}`,
      headers: { cookie: stateCookie },
    });
    expect(cbRes.statusCode).toBe(302);
    expect(cbRes.headers.location).toContain('/executions');
    const sessionCookie = extractCookiePair(cbRes.headers['set-cookie'], 'swarmdev_sid');

    // Replaying same OAuth state must fail
    const replayRes = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/github/callback?code=oauth_code_123&state=${state}`,
      headers: { cookie: stateCookie },
    });
    expect(replayRes.statusCode).toBe(403);

    // Session endpoint exposes user profile and csrfToken (never internal tokens or cookies)
    const authSess = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { cookie: sessionCookie },
    });
    expect(authSess.statusCode).toBe(200);
    const sessJson = authSess.json<{
      authenticated: boolean;
      csrfToken: string;
      user: { githubUsername: string };
    }>();
    expect(sessJson.authenticated).toBe(true);
    expect(sessJson.user.githubUsername).toBe('octocat-demo');
    expect(sessJson.csrfToken).toBeTruthy();

    // Logout without CSRF is rejected
    const unauthLogout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: sessionCookie },
    });
    expect(unauthLogout.statusCode).toBe(403);

    // Logout with CSRF invalidates server session
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: {
        cookie: sessionCookie,
        'x-csrf-token': sessJson.csrfToken,
      },
    });
    expect(logoutRes.statusCode).toBe(200);

    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { cookie: sessionCookie },
    });
    expect(afterLogout.json()).toMatchObject({ authenticated: false, user: null });

    await app.close();
  });
});
