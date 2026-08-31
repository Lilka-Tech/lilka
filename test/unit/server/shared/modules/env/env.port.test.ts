import { describe, expect, it } from 'bun:test';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';
import { validateEnvironment } from '@/server/shared/modules/env/env.port';

describe('validateEnvironment', () => {
  it('preserves defaults and Joi-compatible environment coercion', () => {
    expect(validateEnvironment({})).toMatchObject({
      NODE_ENV: AppEnv.DEV,
      PORT: 3000,
      LILKA_AI_HISTORY_MAX_MESSAGES: 40,
      LILKA_BROWSE_SESSION_REFRESH_ENABLED: false,
    });
    expect(validateEnvironment({ PORT: '3001', LILKA_BROWSE_SESSION_REFRESH_ENABLED: 'false' })).toMatchObject({
      PORT: 3001,
      LILKA_BROWSE_SESSION_REFRESH_ENABLED: false,
    });
  });

  it('rejects invalid ports, URLs, booleans and numeric bounds', () => {
    expect(() => validateEnvironment({ PORT: 70_000 })).toThrow();
    expect(() => validateEnvironment({ AUTH_ISSUER: 'not-a-url' })).toThrow();
    expect(() => validateEnvironment({ LILKA_BROWSE_SESSION_REFRESH_ENABLED: 'yes' })).toThrow();
    expect(() => validateEnvironment({ LILKA_BROWSE_SESSION_REFRESH_POLL_INTERVAL_MS: 999 })).toThrow();
  });
});
