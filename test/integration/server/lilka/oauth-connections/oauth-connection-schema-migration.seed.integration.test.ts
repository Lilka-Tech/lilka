import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { OAuthConnectionSchemaMigrationSeed } from '@/server/lilka/oauth-connections/outbound/seed/oauth-connection-schema-migration.seed';

describe('OAuthConnectionSchemaMigrationSeed', () => {
  let dataSource: DataSource | undefined;

  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('makes token columns nullable while preserving encrypted-token rows', async () => {
    dataSource = new DataSource({ type: 'sqlite', database: ':memory:', entities: [], synchronize: false });
    await dataSource.initialize();
    await dataSource.query(`CREATE TABLE o_auth_connection_entity (
      id varchar PRIMARY KEY NOT NULL, providerName varchar NOT NULL, accessToken varchar NOT NULL,
      refreshToken varchar NOT NULL, idToken varchar, accountId varchar, tokenExpiresAt datetime,
      userEmail varchar, userName varchar, status varchar NOT NULL DEFAULT 'connected',
      createdAt datetime NOT NULL, updatedAt datetime NOT NULL
    )`);
    await dataSource.query(
      `INSERT INTO o_auth_connection_entity (id, providerName, accessToken, refreshToken, createdAt, updatedAt) VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))`,
      ['1', 'openai-account', 'encrypted-a', 'encrypted-r'],
    );

    await new OAuthConnectionSchemaMigrationSeed(dataSource).onModuleInit();

    const columns = (await dataSource.query('PRAGMA table_info("o_auth_connection_entity")')) as Array<{ name: string; notnull: number }>;
    expect(columns.find((column) => column.name === 'accessToken')?.notnull).toBe(0);
    expect(columns.find((column) => column.name === 'refreshToken')?.notnull).toBe(0);
    expect(columns.some((column) => column.name === 'credentialSource')).toBe(true);
    expect(await dataSource.query('SELECT providerName, accessToken, refreshToken, credentialSource FROM o_auth_connection_entity')).toEqual([
      {
        providerName: 'openai-account',
        accessToken: 'encrypted-a',
        refreshToken: 'encrypted-r',
        credentialSource: 'encrypted_tokens',
      },
    ]);
  });
});
