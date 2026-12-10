import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuthenticationError, BffError } from '../errors/app-error.js';
import {
  SESSION_COOKIE_NAME,
  sessionStore,
  type SessionRecord,
} from './session.js';

declare module 'fastify' {
  interface FastifyRequest {
    session?: SessionRecord;
  }
}

export async function requireSession(
  request: FastifyRequest,
  _reply: FastifyReply
): Promise<void> {
  const cookieVal = request.cookies?.[SESSION_COOKIE_NAME];
  const session = sessionStore.getSessionFromCookie(cookieVal);
  if (!session) {
    throw new AuthenticationError('Valid session required. Please sign in with GitHub.');
  }
  request.session = session;
}

export async function requireCsrf(
  request: FastifyRequest,
  _reply: FastifyReply
): Promise<void> {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase())) {
    return;
  }

  const session = request.session;
  if (!session) {
    throw new AuthenticationError('Session required');
  }

  const headerToken = request.headers['x-csrf-token'];
  if (typeof headerToken !== 'string' || !headerToken) {
    throw new BffError('CSRF_ERROR', 'Missing CSRF token', 403);
  }

  const a = Buffer.from(headerToken, 'utf8');
  const b = Buffer.from(session.csrfToken, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new BffError('CSRF_ERROR', 'Invalid CSRF token', 403);
  }
}
