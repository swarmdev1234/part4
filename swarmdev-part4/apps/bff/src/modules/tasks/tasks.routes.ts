import type { FastifyPluginAsync } from 'fastify';
import { CreateTaskRequestSchema } from '@swarmdev/contracts';
import type { CoreAdapter } from '../../integrations/types.js';
import { requireCsrf, requireSession } from '../../shared/auth/auth.middleware.js';
import { ValidationError } from '../../shared/errors/app-error.js';

export function createTasksRoutes(coreAdapter: CoreAdapter): FastifyPluginAsync {
  return async (fastify) => {
    fastify.addHook('preHandler', requireSession);

    fastify.post(
      '/api/v1/tasks',
      {
        preHandler: [requireCsrf],
        schema: {
          description: 'Validate and submit a new autonomous coding task to Core Backend',
          tags: ['Tasks'],
        },
      },
      async (req, reply) => {
        const parsed = CreateTaskRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError('Invalid task submission', parsed.error.issues);
        }

        const idempotencyKey =
          typeof req.headers['idempotency-key'] === 'string'
            ? req.headers['idempotency-key']
            : undefined;

        const task = await coreAdapter.createTask(req.session!.user.id, parsed.data, {
          idempotencyKey,
          correlationId: req.id,
        });

        return reply.code(202).send({ task });
      }
    );

    fastify.get(
      '/api/v1/tasks',
      {
        schema: {
          description: 'List coding tasks accessible to the authenticated user',
          tags: ['Tasks'],
        },
      },
      async (req, reply) => {
        const tasks = await coreAdapter.listTasks(req.session!.user.id, req.id);
        return reply.code(200).send({ tasks });
      }
    );

    fastify.get<{ Params: { taskId: string } }>(
      '/api/v1/tasks/:taskId',
      {
        schema: {
          description: 'Get details for a specific task',
          tags: ['Tasks'],
        },
      },
      async (req, reply) => {
        const task = await coreAdapter.getTask(
          req.session!.user.id,
          req.params.taskId,
          req.id
        );
        return reply.code(200).send({ task });
      }
    );
  };
}
