import type { FastifyPluginAsync } from 'fastify';
import { UpdateSettingsSchema, type SettingsResponse } from '@swarmdev/contracts';
import { env } from '../../config/env.js';
import type { CoreAdapter } from '../../integrations/types.js';
import { requireCsrf, requireSession } from '../../shared/auth/auth.middleware.js';
import { sessionStore } from '../../shared/auth/session.js';
import { ValidationError } from '../../shared/errors/app-error.js';

export function createSettingsRoutes(coreAdapter: CoreAdapter): FastifyPluginAsync {
  return async (fastify) => {
    fastify.addHook('preHandler', requireSession);

    fastify.get(
      '/api/v1/settings',
      {
        schema: {
          description: 'Get authenticated GitHub account, installation status, and UI preferences',
          tags: ['Settings'],
        },
      },
      async (req, reply) => {
        const session = req.session!;
        const [installationStatus, connectedRepositories] = await Promise.all([
          coreAdapter.getInstallationStatus(session.user.id, req.id),
          coreAdapter.listRepositories(session.user.id, req.id).catch(() => []),
        ]);

        const body: SettingsResponse = {
          user: session.user,
          installationStatus,
          connectedRepositories,
          preferences: session.preferences,
          mockMode: env.MOCK_MODE,
        };
        return reply.code(200).send(body);
      }
    );

    fastify.patch(
      '/api/v1/settings',
      {
        preHandler: [requireCsrf],
        schema: {
          description: 'Update user UI preferences in server-side session',
          tags: ['Settings'],
        },
      },
      async (req, reply) => {
        const parsed = UpdateSettingsSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError('Invalid settings update', parsed.error.issues);
        }

        const updated = sessionStore.updatePreferences(req.session!.sessionId, parsed.data);
        return reply.code(200).send({ preferences: updated });
      }
    );
  };
}
