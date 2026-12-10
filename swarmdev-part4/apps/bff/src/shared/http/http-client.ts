import crypto from 'node:crypto';
import { BffError } from '../errors/app-error.js';

export interface HttpRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  correlationId?: string;
  /**
   * Only safe idempotent operations (e.g. GET) should enable retries.
   * POST task creation must never retry blindly on timeout.
   */
  retries?: number;
}

export async function httpJsonRequest<T>(
  url: string,
  options: HttpRequestOptions = {}
): Promise<T> {
  const method = options.method ?? 'GET';
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxRetries = method === 'GET' ? (options.retries ?? 1) : 0;
  const correlationId = options.correlationId ?? `corr_${crypto.randomUUID()}`;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        headers: {
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          'X-Correlation-Id': correlationId,
          ...(options.headers ?? {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });

      const rawText = await res.text();
      let parsed: unknown = {};
      if (rawText) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = { message: rawText };
        }
      }

      if (!res.ok) {
        const msg =
          (typeof parsed === 'object' &&
            parsed !== null &&
            'message' in parsed &&
            typeof (parsed as { message: unknown }).message === 'string' &&
            (parsed as { message: string }).message) ||
          `Upstream service responded with status ${res.status}`;

        if (res.status === 404) {
          throw new BffError('RESOURCE_NOT_FOUND', msg, 404);
        }
        if (res.status === 401) {
          throw new BffError('AUTHENTICATION_ERROR', 'Upstream service authentication failed', 502);
        }
        if (res.status === 403) {
          throw new BffError('AUTHORIZATION_ERROR', msg, 403);
        }
        if (res.status === 409) {
          throw new BffError('CONFLICT_ERROR', msg, 409);
        }
        if (res.status >= 400 && res.status < 500) {
          throw new BffError('VALIDATION_ERROR', msg, res.status);
        }
        throw new BffError('UPSTREAM_ERROR', msg, 502);
      }

      return parsed as T;
    } catch (err) {
      lastError = err;
      if (err instanceof BffError && err.statusCode < 500) {
        throw err;
      }
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      if (attempt === maxRetries) {
        if (isTimeout) {
          throw new BffError(
            'UPSTREAM_TIMEOUT',
            `Upstream request timed out after ${timeoutMs}ms`,
            504
          );
        }
        if (err instanceof BffError) {
          throw err;
        }
        throw new BffError(
          'UPSTREAM_ERROR',
          `Upstream service unavailable: ${err instanceof Error ? err.message : String(err)}`,
          502
        );
      }
      await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
    }
  }

  throw lastError;
}
