import { describe, expect, it, vi } from 'vitest';
import { loadBffEnv } from '../../src/config/env.js';
import { SessionStore } from '../../src/shared/auth/session.js';

describe('SessionStore & Auth Security Unit Tests', () => {
  const sampleUser = {
    id: 'user_alice',
    githubId: 1001,
    githubUsername: 'alice-dev',
    displayName: 'Alice Dev',
    avatarUrl: 'https://avatars.githubusercontent.com/u/1001',
    email: 'alice@example.com',
  };

  it('signs and verifies cookie values and rejects tampered signatures', () => {
    const store = new SessionStore();
    const signed = store.signValue('sess_abc123');
    expect(store.verifySignedValue(signed)).toBe('sess_abc123');
    expect(store.verifySignedValue(`${signed}tamper`)).toBeNull();
    expect(store.verifySignedValue('no-dot-value')).toBeNull();
    expect(store.verifySignedValue(undefined)).toBeNull();
  });

  it('enforces single-use OAuth state validation and rejects mismatched or replayed states', () => {
    const store = new SessionStore();
    const state = store.createOAuthState('/tasks/new');
    const cookieSigned = store.signValue(state);

    // Mismatched query state fails without consuming if cookie invalid
    expect(store.consumeOAuthState('wrong_state', cookieSigned)).toEqual({
      valid: false,
      returnTo: '/',
    });

    // Valid match succeeds once
    expect(store.consumeOAuthState(state, cookieSigned)).toEqual({
      valid: true,
      returnTo: '/tasks/new',
    });

    // Replay with same valid cookie fails because state is single-use
    expect(store.consumeOAuthState(state, cookieSigned)).toEqual({
      valid: false,
      returnTo: '/',
    });
  });

  it('expires OAuth state after 10 minutes and expired sessions automatically', () => {
    vi.useFakeTimers();
    try {
      const store = new SessionStore();
      const state = store.createOAuthState('/repositories');
      const signedState = store.signValue(state);

      vi.advanceTimersByTime(11 * 60 * 1000);
      expect(store.consumeOAuthState(state, signedState).valid).toBe(false);

      const session = store.createSession(sampleUser);
      const signedSession = store.signValue(session.sessionId);
      expect(store.getSessionFromCookie(signedSession)?.user.id).toBe('user_alice');

      vi.advanceTimersByTime(86401 * 1000);
      expect(store.getSessionFromCookie(signedSession)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('deletes session explicitly on logout', () => {
    const store = new SessionStore();
    const session = store.createSession(sampleUser);
    const signed = store.signValue(session.sessionId);
    expect(store.getSessionFromCookie(signed)).not.toBeNull();

    store.deleteSession(signed);
    expect(store.getSessionFromCookie(signed)).toBeNull();
  });

  it('forbids MOCK_MODE=true in production and requires GitHub OAuth credentials', () => {
    expect(() =>
      loadBffEnv({
        NODE_ENV: 'production',
        MOCK_MODE: 'true',
        GITHUB_OAUTH_CLIENT_ID: 'id',
        GITHUB_OAUTH_CLIENT_SECRET: 'secret',
      })
    ).toThrow(/MOCK_MODE=true is strictly forbidden/i);

    expect(() =>
      loadBffEnv({
        NODE_ENV: 'production',
        MOCK_MODE: 'false',
      })
    ).toThrow(/GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET are required/i);
  });
});
