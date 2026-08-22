import { ConfigModule } from '@nestjs/config';
import Joi from 'joi';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';

const isGlobal = true;
const validationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid(...Object.values(AppEnv))
    .default(AppEnv.DEV),

  PORT: Joi.number().port().default(3000),

  OPEN_VSX_BASE_URL: Joi.string().uri().default('https://open-vsx.org/api'),
  SKILLS_SH_BASE_URL: Joi.string().uri().default('https://skills.sh/api'),
  HUGGINGFACE_CATALOG_BASE_URL: Joi.string().uri().default('https://huggingface.co/api'),
  HUGGINGFACE_HUB_BASE_URL: Joi.string().uri().default('https://huggingface.co'),
  SKILLREGISTRY_BASE_URL: Joi.string().uri().default('https://skillregistry.io/api'),

  DATABASE_URL: Joi.string().default('sqlite:dev.db'),

  STRIPE_SECRET_KEY: Joi.string().default('sk_test_51S6iSFLY4n5oX0x7v0j2l3z1y4x3w2v1u0t9s8r7q6p5o4n3m2l1k0j9i8h7g6f5e4d3c2b1a0d9c8b7a6'),

  STRIPE_WEBHOOK_SECRET: Joi.string().default('whsec_X6iSFLY4n5oX0x7v0j2l3z1y4x3w2v1u0t9s8r7q6p5o4n3m2l1k0j9i8h7g6f5e4d3c2b1a0d9c8b7a6'),

  BILLING_SUCCESS_URL: Joi.string().uri().default('http://localhost:5173/settings?billing=success'),

  BILLING_CANCEL_URL: Joi.string().uri().default('http://localhost:5173/settings?billing=cancelled'),

  AUTH_ISSUER: Joi.string().uri().default('http://localhost:3000'),

  AUTH_JWKS_URL: Joi.string().uri().default('http://localhost:3000/.well-known/jwks.json'),

  LILKA_AI_HISTORY_MAX_MESSAGES: Joi.number().integer().min(0).default(40),

  LILKA_AI_HISTORY_CONTEXT_RESERVE_TOKENS: Joi.number().integer().min(0).default(1024),

  LILKA_MCP_STDIO_ALLOWLIST: Joi.string().default('bun,bunx,node,npx'),

  LILKA_BROWSE_SESSION_REFRESH_ENABLED: Joi.boolean().default(false),

  LILKA_BROWSE_SESSION_REFRESH_POLL_INTERVAL_MS: Joi.number().integer().min(1000).default(60_000),
});

export const EnvModule = ConfigModule.forRoot({
  isGlobal,
  validationSchema,
  validationOptions: {
    abortEarly: true,
    allowUnknown: true,
    stripUnknown: true,
  },
});
