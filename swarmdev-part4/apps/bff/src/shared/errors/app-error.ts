import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

export type BffErrorCode =
  | 'VALIDATION_ERROR'
  | 'AUTHENTICATION_ERROR'
  | 'AUTHORIZATION_ERROR'
  | 'CSRF_ERROR'
  | 'RESOURCE_NOT_FOUND'
  | 'CONFLICT_ERROR'
  | 'RATE_LIMIT_EXCEEDED'
  | 'UPSTREAM_TIMEOUT'
  | 'UPSTREAM_ERROR'
  | 'INTERNAL_SERVER_ERROR';

export class BffError extends Error {
  public readonly statusCode: number;
  public readonly code: BffErrorCode;
  public readonly details?: unknown;

  constructor(code: BffErrorCode, message: string, statusCode = 500, details?: unknown) {
    super(message);
    this.name = 'BffError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class ValidationError extends BffError {
  constructor(message: string, details?: unknown) {
    super('VALIDATION_ERROR', message, 400, details);
    this.name = 'ValidationError';
  }
}

export class AuthenticationError extends BffError {
  constructor(message = 'Authentication required') {
    super('AUTHENTICATION_ERROR', message, 401);
    this.name = 'AuthenticationError';
  }
}

export class AuthorizationError extends BffError {
  constructor(message = 'You do not have permission to access this resource') {
    super('AUTHORIZATION_ERROR', message, 403);
    this.name = 'AuthorizationError';
  }
}

export class NotFoundError extends BffError {
  constructor(message = 'Resource not found') {
    super('RESOURCE_NOT_FOUND', message, 404);
    this.name = 'NotFoundError';
  }
}

export function bffErrorHandler(
  error: FastifyError | BffError | ZodError | Error,
  request: FastifyRequest,
  reply: FastifyReply
): void {
  const correlationId = (request.headers['x-correlation-id'] as string | undefined) ?? request.id;

  if (error instanceof BffError) {
    request.log.warn({ code: error.code, statusCode: error.statusCode }, error.message);
    void reply.code(error.statusCode).send({
      statusCode: error.statusCode,
      error: error.name,
      code: error.code,
      message: error.message,
      correlationId,
      ...(error.details !== undefined ? { details: error.details } : {}),
    });
    return;
  }

  if (error instanceof ZodError) {
    void reply.code(400).send({
      statusCode: 400,
      error: 'ValidationError',
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      correlationId,
      details: error.issues,
    });
    return;
  }

  const fastifyErr = error as FastifyError;
  if (fastifyErr.validation) {
    void reply.code(400).send({
      statusCode: 400,
      error: 'ValidationError',
      code: 'VALIDATION_ERROR',
      message: fastifyErr.message || 'Invalid request',
      correlationId,
      details: fastifyErr.validation,
    });
    return;
  }

  const statusCode =
    fastifyErr.statusCode && fastifyErr.statusCode >= 400 ? fastifyErr.statusCode : 500;
  request.log.error({ err: error, statusCode }, 'Unhandled BFF error');

  // Never expose stack traces or raw upstream internals to browser clients
  void reply.code(statusCode).send({
    statusCode,
    error: statusCode >= 500 ? 'InternalServerError' : 'RequestError',
    code: statusCode === 429 ? 'RATE_LIMIT_EXCEEDED' : 'INTERNAL_SERVER_ERROR',
    message: statusCode >= 500 ? 'An unexpected server error occurred' : error.message,
    correlationId,
  });
}
