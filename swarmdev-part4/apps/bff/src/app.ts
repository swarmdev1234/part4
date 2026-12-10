import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { env } from './config/env.js';
import { HttpCoreAdapter } from './integrations/core/http-core.adapter.js';
import { HttpMonitoringAdapter } from './integrations/monitoring/http-monitoring.adapter.js';
import { MockPlatformAdapter } from './integrations/mock/mock-platform.adapter.js';
import type { CoreAdapter, MonitoringAdapter } from './integrations/types.js';
import { createAgentsRoutes } from './modules/agents/agents.routes.js';
import { createAuthRoutes, type GitHubOAuthExchangeFn } from './modules/auth/auth.routes.js';
import { createDashboardRoutes } from './modules/dashboard/dashboard.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { createRepositoriesRoutes } from './modules/repositories/repositories.routes.js';
import { createSettingsRoutes } from './modules/settings/settings.routes.js';
import { createTasksRoutes } from './modules/tasks/tasks.routes.js';
import { bffErrorHandler } from './shared/errors/app-error.js';
import { loggerOptions } from './shared/logger/logger.js';

export interface BuildBffAppOptions {
  coreAdapter?: CoreAdapter;
  monitoringAdapter?: MonitoringAdapter;
  oauthExchange?: GitHubOAuthExchangeFn;
}

export async function buildBffApp(
  options: BuildBffAppOptions = {}
): Promise<FastifyInstance> {
  let coreAdapter = options.coreAdapter;
  let monitoringAdapter = options.monitoringAdapter;

  if (!coreAdapter || !monitoringAdapter) {
    if (env.MOCK_MODE) {
      const mock = new MockPlatformAdapter();
      coreAdapter = coreAdapter ?? mock;
      monitoringAdapter = monitoringAdapter ?? mock;
    } else {
      coreAdapter = coreAdapter ?? new HttpCoreAdapter();
      monitoringAdapter = monitoringAdapter ?? new HttpMonitoringAdapter();
    }
  }

  const app = Fastify({
    logger: loggerOptions,
    requestIdHeader: 'x-correlation-id',
  });

  app.setErrorHandler(bffErrorHandler);

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  await app.register(cors, {
    origin: [env.WEB_ORIGIN],
    credentials: true,
  });

  await app.register(cookie);

  await app.register(rateLimit, {
    max: env.RATE_LIMIT_MAX,
    timeWindow: env.RATE_LIMIT_WINDOW_MS,
    allowList: ['127.0.0.1', '::1', 'localhost'],
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'SwarmDev BFF API',
        description: 'Backend for Frontend API for GitHub OAuth, tasks, repositories, and real-time agent monitoring',
        version: '1.0.0',
      },
      tags: [
        { name: 'Health' },
        { name: 'Auth' },
        { name: 'Dashboard' },
        { name: 'Repositories' },
        { name: 'Tasks' },
        { name: 'Agents' },
        { name: 'Settings' },
      ],
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
  });

  await app.register(healthRoutes);
  await app.register(createAuthRoutes(coreAdapter, options.oauthExchange));
  await app.register(createDashboardRoutes(coreAdapter, monitoringAdapter));
  await app.register(createRepositoriesRoutes(coreAdapter));
  await app.register(createTasksRoutes(coreAdapter));
  await app.register(createAgentsRoutes(coreAdapter, monitoringAdapter));
  await app.register(createSettingsRoutes(coreAdapter));

  return app;
}
