import type { FastifyPluginAsync } from 'fastify';
import type { CoreAdapter } from '../../integrations/types.js';
import { requireSession } from '../../shared/auth/auth.middleware.js';

export function createRepositoriesRoutes(coreAdapter: CoreAdapter): FastifyPluginAsync {
  return async (fastify) => {
    fastify.addHook('preHandler', requireSession);

    fastify.get(
      '/api/v1/repositories',
      {
        schema: {
          description: 'List GitHub repositories accessible to the user via Core Backend',
          tags: ['Repositories'],
        },
      },
      async (req, reply) => {
        const userId = req.session!.user.id;
        const [repositories, installationStatus] = await Promise.all([
          coreAdapter.listRepositories(userId, req.id),
          coreAdapter.getInstallationStatus(userId, req.id),
        ]);
        return reply.code(200).send({ repositories, installationStatus });
      }
    );

    fastify.get<{ Params: { repositoryId: string } }>(
      '/api/v1/repositories/:repositoryId',
      {
        schema: {
          description: 'Get details for a specific authorized repository',
          tags: ['Repositories'],
          params: {
            type: 'object',
            properties: { repositoryId: { type: 'string' } },
            required: ['repositoryId'],
          },
        },
      },
      async (req, reply) => {
        const repository = await coreAdapter.getRepository(
          req.session!.user.id,
          req.params.repositoryId,
          req.id
        );
        return reply.code(200).send({ repository });
      }
    );
  };
}
