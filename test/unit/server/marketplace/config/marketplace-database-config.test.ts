import { afterEach, describe, expect, it } from 'bun:test';
import { MarketplaceDatabaseConfig } from '@/server/marketplace/config/marketplace-database.config';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';

const originalNodeEnv = process.env.NODE_ENV;
const originalDatabaseUrl = process.env.DATABASE_URL;

afterEach(() => {
  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = originalNodeEnv;
  }

  if (originalDatabaseUrl === undefined) {
    delete process.env.DATABASE_URL;
  } else {
    process.env.DATABASE_URL = originalDatabaseUrl;
  }
});

describe('MarketplaceDatabaseConfig', () => {
  it('fails remote startup config without DATABASE_URL', () => {
    expect(() =>
      MarketplaceDatabaseConfig.createTypeOrmOptions({
        NODE_ENV: AppEnv.STG,
      }),
    ).toThrow('DATABASE_URL is required for remote marketplace environments');
  });

  it('disables schema sync for staging and production databases', () => {
    const stagingOptions = MarketplaceDatabaseConfig.createTypeOrmOptions({
      NODE_ENV: AppEnv.STG,
      DATABASE_URL: '/tmp/lilka-marketplace-staging.sqlite',
    });
    const productionOptions = MarketplaceDatabaseConfig.createTypeOrmOptions({
      NODE_ENV: AppEnv.PRD,
      DATABASE_URL: '/tmp/lilka-marketplace-production.sqlite',
    });

    expect(stagingOptions.synchronize).toBe(false);
    expect(productionOptions.synchronize).toBe(false);
    expect(stagingOptions.database).toBe('/tmp/lilka-marketplace-staging.sqlite');
    expect(productionOptions.database).toBe('/tmp/lilka-marketplace-production.sqlite');
  });

  it('keeps local and test databases isolated with schema sync enabled', () => {
    const localOptions = MarketplaceDatabaseConfig.createTypeOrmOptions({
      NODE_ENV: AppEnv.DEV,
    });
    const testOptions = MarketplaceDatabaseConfig.createTypeOrmOptions({
      NODE_ENV: 'test',
    });
    const developmentOptions = MarketplaceDatabaseConfig.createTypeOrmOptions({
      NODE_ENV: 'development',
    });

    expect(localOptions.database).toBe(':memory:');
    expect(testOptions.database).toBe(':memory:');
    expect(developmentOptions.database).toBe(':memory:');
    expect(localOptions.synchronize).toBe(true);
    expect(testOptions.synchronize).toBe(true);
    expect(developmentOptions.synchronize).toBe(true);
  });
});
