import type { FastifyPluginAsync } from 'fastify';
import { env } from '../../config/env.js';
import type { CoreAdapter, GitHubOAuthUserProfile } from '../../integrations/types.js';
import { requireCsrf, requireSession } from '../../shared/auth/auth.middleware.js';
import {
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  sessionStore,
} from '../../shared/auth/session.js';
import { BffError, ValidationError } from '../../shared/errors/app-error.js';

export interface GitHubOAuthExchangeFn {
  (code: string): Promise<GitHubOAuthUserProfile>;
}

async function exchangeRealGitHubCode(code: string): Promise<GitHubOAuthUserProfile> {
  if (!env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_CLIENT_SECRET) {
    throw new BffError(
      'INTERNAL_SERVER_ERROR',
      'GitHub OAuth client credentials are not configured',
      500
    );
  }

  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      client_id: env.GITHUB_OAUTH_CLIENT_ID,
      client_secret: env.GITHUB_OAUTH_CLIENT_SECRET,
      code,
      redirect_uri: env.GITHUB_OAUTH_CALLBACK_URL,
    }),
    signal: AbortSignal.timeout(env.REQUEST_TIMEOUT_MS),
  });

  if (!tokenRes.ok) {
    throw new BffError('UPSTREAM_ERROR', 'Failed to exchange GitHub OAuth code', 502);
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };
  if (!tokenData.access_token) {
    throw new BffError(
      'AUTHENTICATION_ERROR',
      tokenData.error_description || 'GitHub OAuth authorization failed',
      401
    );
  }

  const userRes = await fetch('https://api.github.com/user', {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${tokenData.access_token}`,
      'User-Agent': 'SwarmDev-BFF',
    },
    signal: AbortSignal.timeout(env.REQUEST_TIMEOUT_MS),
  });

  if (!userRes.ok) {
    throw new BffError('UPSTREAM_ERROR', 'Failed to fetch GitHub user identity', 502);
  }

  const ghUser = (await userRes.json()) as {
    id: number;
    login: string;
    name?: string | null;
    avatar_url?: string;
    email?: string | null;
  };

  let email = ghUser.email ?? null;
  if (!email) {
    try {
      const emailsRes = await fetch('https://api.github.com/user/emails', {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${tokenData.access_token}`,
          'User-Agent': 'SwarmDev-BFF',
        },
        signal: AbortSignal.timeout(4000),
      });
      if (emailsRes.ok) {
        const emails = (await emailsRes.json()) as Array<{ email: string; primary: boolean }>;
        email = emails.find((e) => e.primary)?.email ?? emails[0]?.email ?? null;
      }
    } catch {
      // Non-fatal if user email scope is private
    }
  }

  // OAuth access token is intentionally discarded after fetching verified identity
  return {
    githubId: ghUser.id,
    githubUsername: ghUser.login,
    displayName: ghUser.name || ghUser.login,
    avatarUrl: ghUser.avatar_url || '',
    email,
  };
}

function getSafeReturnPath(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/';
  return raw;
}

export function createAuthRoutes(
  coreAdapter: CoreAdapter,
  oauthExchange: GitHubOAuthExchangeFn = exchangeRealGitHubCode
): FastifyPluginAsync {
  return async (fastify) => {
    const isProd = env.NODE_ENV === 'production';

    // Step 1: Initiate GitHub OAuth flow
    fastify.get<{ Querystring: { returnTo?: string } }>(
      '/api/v1/auth/github',
      {
        schema: {
          description: 'Initiate GitHub OAuth login flow',
          tags: ['Auth'],
        },
      },
      async (req, reply) => {
        const returnTo = getSafeReturnPath(req.query.returnTo);
        const state = sessionStore.createOAuthState(returnTo);
        const signedState = sessionStore.signValue(state);

        reply.setCookie(OAUTH_STATE_COOKIE_NAME, signedState, {
          httpOnly: true,
          sameSite: 'lax',
          secure: isProd,
          path: '/',
          maxAge: 600,
        });

        if (env.MOCK_MODE && !env.GITHUB_OAUTH_CLIENT_ID) {
          const callbackUrl = new URL(env.GITHUB_OAUTH_CALLBACK_URL);
          callbackUrl.searchParams.set('code', 'mock_github_oauth_code');
          callbackUrl.searchParams.set('state', state);
          return reply.redirect(callbackUrl.toString());
        }

        if (!env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_CLIENT_SECRET) {
          throw new BffError(
            'INTERNAL_SERVER_ERROR',
            'GitHub OAuth is not configured. Set GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET in .env.',
            500
          );
        }

        const authorizeUrl = new URL('https://github.com/login/oauth/authorize');
        authorizeUrl.searchParams.set('client_id', env.GITHUB_OAUTH_CLIENT_ID);
        authorizeUrl.searchParams.set('redirect_uri', env.GITHUB_OAUTH_CALLBACK_URL);
        authorizeUrl.searchParams.set('scope', 'read:user user:email');
        authorizeUrl.searchParams.set('state', state);

        return reply.redirect(authorizeUrl.toString());
      }
    );

    // Step 2: Handle GitHub OAuth callback
    fastify.get<{ Querystring: { code?: string; state?: string; error?: string } }>(
      '/api/v1/auth/github/callback',
      {
        schema: {
          description: 'Handle GitHub OAuth callback, verify state, and issue HTTP-only session cookie',
          tags: ['Auth'],
        },
      },
      async (req, reply) => {
        if (req.query.error) {
          throw new BffError('AUTHENTICATION_ERROR', `GitHub OAuth error: ${req.query.error}`, 401);
        }

        const { code, state } = req.query;
        if (!code || !state) {
          throw new ValidationError('Missing OAuth code or state parameter');
        }

        const stateCookie = req.cookies?.[OAUTH_STATE_COOKIE_NAME];
        const { valid, returnTo } = sessionStore.consumeOAuthState(state, stateCookie);
        reply.clearCookie(OAUTH_STATE_COOKIE_NAME, { path: '/' });

        if (!valid) {
          throw new BffError(
            'CSRF_ERROR',
            'Invalid or expired OAuth state parameter',
            403
          );
        }

        let profile: GitHubOAuthUserProfile;
        if (env.MOCK_MODE && code === 'mock_github_oauth_code') {
          profile = {
            githubId: 900001,
            githubUsername: 'mock-octocat',
            displayName: 'Mock Octocat (Demo)',
            avatarUrl: 'https://avatars.githubusercontent.com/u/583231?v=4',
            email: 'mock-octocat@swarmdev.local',
          };
        } else {
          profile = await oauthExchange(code);
        }

        const syncedUser = await coreAdapter.syncUser(profile, req.id);
        const session = sessionStore.createSession(syncedUser);
        const signedSid = sessionStore.signValue(session.sessionId);

        reply.setCookie(SESSION_COOKIE_NAME, signedSid, {
          httpOnly: true,
          sameSite: 'lax',
          secure: isProd,
          path: '/',
          maxAge: env.SESSION_TTL_SECONDS,
        });

        const redirectTarget = new URL(returnTo, env.WEB_ORIGIN).toString();
        return reply.redirect(redirectTarget);
      }
    );

    // Step 3: Check current session
    fastify.get(
      '/api/v1/auth/session',
      {
        schema: {
          description: 'Check current authentication session status and CSRF token',
          tags: ['Auth'],
        },
      },
      async (req, reply) => {
        const session = sessionStore.getSessionFromCookie(req.cookies?.[SESSION_COOKIE_NAME]);
        if (!session) {
          return reply.code(200).send({
            authenticated: false,
            mockMode: env.MOCK_MODE,
            csrfToken: null,
            user: null,
          });
        }

        return reply.code(200).send({
          authenticated: true,
          mockMode: env.MOCK_MODE,
          csrfToken: session.csrfToken,
          user: session.user,
        });
      }
    );

    // Step 4: Logout
    fastify.post(
      '/api/v1/auth/logout',
      {
        preHandler: [requireSession, requireCsrf],
        schema: {
          description: 'Destroy current server-side session and clear cookie',
          tags: ['Auth'],
        },
      },
      async (req, reply) => {
        sessionStore.deleteSession(req.cookies?.[SESSION_COOKIE_NAME]);
        reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
        return reply.code(200).send({ success: true });
      }
    );
  };
}
