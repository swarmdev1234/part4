import crypto from 'node:crypto';
import type { AuthenticatedUser, UserPreferences } from '@swarmdev/contracts';
import { env } from '../../config/env.js';

export const SESSION_COOKIE_NAME = 'swarmdev_sid';
export const OAUTH_STATE_COOKIE_NAME = 'swarmdev_oauth_state';

export interface SessionRecord {
  sessionId: string;
  user: AuthenticatedUser;
  csrfToken: string;
  preferences: UserPreferences;
  createdAtMs: number;
  expiresAtMs: number;
}

interface OAuthStateEntry {
  state: string;
  returnTo: string;
  createdAtMs: number;
  expiresAtMs: number;
}

const DEFAULT_PREFERENCES: UserPreferences = {
  autoScrollLogs: true,
  defaultBaseBranch: 'main',
  compactTables: false,
};

export class SessionStore {
  private sessions = new Map<string, SessionRecord>();
  private oauthStates = new Map<string, OAuthStateEntry>();

  public signValue(value: string): string {
    const sig = crypto
      .createHmac('sha256', env.SESSION_SECRET)
      .update(value)
      .digest('base64url');
    return `${value}.${sig}`;
  }

  public verifySignedValue(signed: string | undefined): string | null {
    if (!signed || !signed.includes('.')) return null;
    const dotIdx = signed.lastIndexOf('.');
    const value = signed.slice(0, dotIdx);
    const sig = signed.slice(dotIdx + 1);
    if (!value || !sig) return null;

    const expectedSig = crypto
      .createHmac('sha256', env.SESSION_SECRET)
      .update(value)
      .digest('base64url');

    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length) return null;
    if (!crypto.timingSafeEqual(a, b)) return null;
    return value;
  }

  public createOAuthState(returnTo = '/'): string {
    const state = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    this.oauthStates.set(state, {
      state,
      returnTo,
      createdAtMs: now,
      expiresAtMs: now + 10 * 60 * 1000, // 10 min
    });
    return state;
  }

  public consumeOAuthState(
    queryState: string | undefined,
    cookieSignedState: string | undefined
  ): { valid: boolean; returnTo: string } {
    if (!queryState || !cookieSignedState) {
      return { valid: false, returnTo: '/' };
    }
    const cookieState = this.verifySignedValue(cookieSignedState);
    if (!cookieState) {
      return { valid: false, returnTo: '/' };
    }

    const a = Buffer.from(queryState, 'utf8');
    const b = Buffer.from(cookieState, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, returnTo: '/' };
    }

    const entry = this.oauthStates.get(queryState);
    this.oauthStates.delete(queryState);

    if (!entry || Date.now() > entry.expiresAtMs) {
      return { valid: false, returnTo: '/' };
    }

    return { valid: true, returnTo: entry.returnTo };
  }

  public createSession(user: AuthenticatedUser): SessionRecord {
    const sessionId = `sess_${crypto.randomBytes(24).toString('hex')}`;
    const csrfToken = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    const record: SessionRecord = {
      sessionId,
      user,
      csrfToken,
      preferences: { ...DEFAULT_PREFERENCES },
      createdAtMs: now,
      expiresAtMs: now + env.SESSION_TTL_SECONDS * 1000,
    };
    this.sessions.set(sessionId, record);
    return record;
  }

  public getSessionFromCookie(signedCookie: string | undefined): SessionRecord | null {
    const sessionId = this.verifySignedValue(signedCookie);
    if (!sessionId) return null;

    const record = this.sessions.get(sessionId);
    if (!record) return null;

    if (Date.now() > record.expiresAtMs) {
      this.sessions.delete(sessionId);
      return null;
    }

    return record;
  }

  public updatePreferences(
    sessionId: string,
    patch: Partial<UserPreferences>
  ): UserPreferences | null {
    const record = this.sessions.get(sessionId);
    if (!record) return null;
    record.preferences = { ...record.preferences, ...patch };
    return record.preferences;
  }

  public deleteSession(signedCookie: string | undefined): void {
    const sessionId = this.verifySignedValue(signedCookie);
    if (sessionId) {
      this.sessions.delete(sessionId);
    }
  }

  public clearAll(): void {
    this.sessions.clear();
    this.oauthStates.clear();
  }
}

export const sessionStore = new SessionStore();
