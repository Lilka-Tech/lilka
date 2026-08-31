import { ConfigModule } from '@nestjs/config';
import { z } from 'zod';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';

const isGlobal = true;
const booleanFromEnv = z.preprocess((value) => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}, z.boolean());

const validationSchema = z.object({
  NODE_ENV: z.enum(AppEnv).default(AppEnv.DEV),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  OPEN_VSX_BASE_URL: z.url().default('https://open-vsx.org/api'),
  SKILLS_SH_BASE_URL: z.url().default('https://skills.sh/api'),
  HUGGINGFACE_CATALOG_BASE_URL: z.url().default('https://huggingface.co/api'),
  HUGGINGFACE_HUB_BASE_URL: z.url().default('https://huggingface.co'),
  SKILLREGISTRY_BASE_URL: z.url().default('https://skillregistry.io/api'),
  DATABASE_URL: z.string().default('sqlite:dev.db'),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_PRO_PRICE_ID: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  BILLING_SUCCESS_URL: z.url().default('http://localhost:5173/settings?billing=success'),
  BILLING_CANCEL_URL: z.url().default('http://localhost:5173/settings?billing=cancelled'),
  AUTH_ISSUER: z.url().default('http://localhost:3000'),
  AUTH_JWKS_URL: z.url().default('http://localhost:3000/.well-known/jwks.json'),
  LILKA_AI_HISTORY_MAX_MESSAGES: z.coerce.number().int().min(0).default(40),
  LILKA_AI_HISTORY_CONTEXT_RESERVE_TOKENS: z.coerce.number().int().min(0).default(1024),
  LILKA_MCP_STDIO_ALLOWLIST: z.string().default('bun,bunx,node,npx'),
  LILKA_BROWSE_SESSION_REFRESH_ENABLED: booleanFromEnv.default(false),
  LILKA_BROWSE_SESSION_REFRESH_POLL_INTERVAL_MS: z.coerce.number().int().min(1_000).default(60_000),
  // Computer Use (desktop control). Disabled by default; the Electron main
  // process sets the overlay bridge host/port/token when the feature is on.
  LILKA_COMPUTER_USE_ENABLED: booleanFromEnv.default(false),
  LILKA_CURSOR_OVERLAY_HOST: z.string().default('127.0.0.1'),
  LILKA_CURSOR_OVERLAY_PORT: z.coerce.number().int().min(0).max(65_535).default(0),
  LILKA_CURSOR_OVERLAY_TOKEN: z.string().default(''),
});

export function validateEnvironment(config: Record<string, unknown>): Record<string, unknown> {
  return validationSchema.parse(config);
}

export const EnvModule = ConfigModule.forRoot({
  isGlobal,
  envFilePath: 'src/infrastructure/env/.env',
  validate: validateEnvironment,
});
