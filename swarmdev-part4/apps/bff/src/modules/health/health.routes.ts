import type { FastifyPluginAsync } from 'fastify';
import { env } from '../../config/env.js';

export const healthRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/health',
    {
      schema: { description: 'BFF liveness check', tags: ['Health'] },
    },
    async (_req, reply) => {
      return reply.code(200).send({
        status: 'ok',
        service: 'swarmdev-bff',
        mockMode: env.MOCK_MODE,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    }
  );

  fastify.get(
    '/ready',
    {
      schema: { description: 'BFF readiness check', tags: ['Health'] },
    },
    async (_req, reply) => {
      return reply.code(200).send({
        status: 'ready',
        service: 'swarmdev-bff',
        mockMode: env.MOCK_MODE,
        timestamp: new Date().toISOString(),
      });
    }
  );
};
