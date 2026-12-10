import { env } from './config/env.js';
import { buildBffApp } from './app.js';
import { logger } from './shared/logger/logger.js';

async function start(): Promise<void> {
  const app = await buildBffApp();
  await app.listen({ port: env.PORT, host: env.HOST });
  logger.info(
    { port: env.PORT, mockMode: env.MOCK_MODE, webOrigin: env.WEB_ORIGIN },
    `SwarmDev BFF listening at http://${env.HOST}:${env.PORT}`
  );
  logger.info(`OpenAPI docs available at http://${env.HOST}:${env.PORT}/docs`);

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down SwarmDev BFF...');
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch((err) => {
  logger.error({ err }, 'Fatal error starting SwarmDev BFF');
  process.exit(1);
});
