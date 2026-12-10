import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: '../../.env' });
dotenv.config();

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((val) => (typeof val === 'boolean' ? val : val.trim().toLowerCase() === 'true'));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3004),
  HOST: z.string().min(1).default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
  BFF_PUBLIC_URL: z.string().url().default('http://localhost:3004'),

  GITHUB_OAUTH_CLIENT_ID: z.string().optional().default(''),
  GITHUB_OAUTH_CLIENT_SECRET: z.string().optional().default(''),
  GITHUB_OAUTH_CALLBACK_URL: z
    .string()
    .url()
    .default('http://localhost:3004/api/v1/auth/github/callback'),

  SESSION_SECRET: z
    .string()
    .min(16, 'SESSION_SECRET must be at least 16 characters')
    .default('dev-session-secret-change-in-production-32chars'),
  SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(86400),

  CORE_SERVICE_URL: z.string().url().default('http://127.0.0.1:3000'),
  CORE_SERVICE_TOKEN: z.string().min(1).default('swarmdev_bff_internal_token_secret'),

  MONITORING_SERVICE_URL: z.string().url().default('http://127.0.0.1:3003'),
  MONITORING_SERVICE_TOKEN: z.string().min(1).default('swarmdev_bff_internal_token_secret'),

  AOL_SERVICE_URL: z.string().url().default('http://127.0.0.1:3002'),
  AOL_SERVICE_TOKEN: z.string().optional().default(''),

  GITHUB_APP_INSTALL_URL: z
    .string()
    .url()
    .default('https://github.com/apps/swarmdev-app/installations/new'),

  MOCK_MODE: booleanFromEnv.default(false),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(8000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(250),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
});

export type BffEnvConfig = z.infer<typeof envSchema>;

export function loadBffEnv(source: NodeJS.ProcessEnv = process.env): BffEnvConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid BFF environment configuration:\n${details}`);
  }

  const cfg = parsed.data;

  // Never allow mock authentication or mock backends in production
  if (cfg.NODE_ENV === 'production' && cfg.MOCK_MODE) {
    throw new Error('MOCK_MODE=true is strictly forbidden when NODE_ENV=production');
  }

  if (cfg.NODE_ENV === 'production' && (!cfg.GITHUB_OAUTH_CLIENT_ID || !cfg.GITHUB_OAUTH_CLIENT_SECRET)) {
    throw new Error(
      'GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET are required in production'
    );
  }

  return cfg;
}

export const env: BffEnvConfig = loadBffEnv();
