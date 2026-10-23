import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  TRANSCRIPTION_SETTINGS_MIGRATION_ID,
  TranscriptionSettingsMigrationSeed,
} from '@/server/lilka/user-settings/outbound/seed/transcription-settings-migration.seed';

describe('TranscriptionSettingsMigrationSeed', () => {
  it('adds transcription defaults transactionally and idempotently', async () => {
    const dataSource = new DataSource({ type: 'sqlite', database: ':memory:' });
    await dataSource.initialize();
    try {
      await dataSource.query('CREATE TABLE user_settings_entity (id varchar PRIMARY KEY NOT NULL)');
      await dataSource.query("INSERT INTO user_settings_entity(id) VALUES ('settings')");
      const migration = new TranscriptionSettingsMigrationSeed(dataSource);

      await migration.run();
      await migration.run();

      const row = (await dataSource.query(
        "SELECT transcriptionWhisperModel, transcriptionLanguage FROM user_settings_entity WHERE id='settings'",
      )) as unknown[];
      expect(row).toEqual([{ transcriptionWhisperModel: 'base', transcriptionLanguage: null }]);
      expect(await dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [TRANSCRIPTION_SETTINGS_MIGRATION_ID])).toHaveLength(1);
    } finally {
      await dataSource.destroy();
    }
  });
  it('upgrades an already migrated installation without resetting local or saved provider preferences', async () => {
    const database = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await database.query(
        'CREATE TABLE user_settings_entity (id varchar PRIMARY KEY NOT NULL, transcriptionWhisperModel varchar, transcriptionLanguage varchar)',
      );
      await database.query("INSERT INTO user_settings_entity VALUES ('settings', 'tiny', 'pt-BR')");
      await database.query('CREATE TABLE lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      await database.query("INSERT INTO lilka_schema_migration VALUES ('202609010002-transcription-settings', CURRENT_TIMESTAMP, NULL)");
      const migration = new TranscriptionSettingsMigrationSeed(database);
      await migration.run();
      const [row] = await database.query('SELECT * FROM user_settings_entity');
      expect(row).toMatchObject({
        transcriptionWhisperModel: 'tiny',
        transcriptionLanguage: 'pt-BR',
        transcriptionBackend: 'whisper-local',
        transcriptionProviderId: null,
        transcriptionModel: null,
        transcriptionCredentialId: null,
      });
      await database.query(
        "UPDATE user_settings_entity SET transcriptionBackend='openai-compatible', transcriptionProviderId='selected-provider', transcriptionModel='speech-model', transcriptionCredentialId='selected-key'",
      );
      await migration.run();
      expect((await database.query('SELECT * FROM user_settings_entity'))[0]).toMatchObject({
        transcriptionWhisperModel: 'tiny',
        transcriptionBackend: 'openai-compatible',
        transcriptionProviderId: 'selected-provider',
        transcriptionModel: 'speech-model',
        transcriptionCredentialId: 'selected-key',
      });
      expect(await database.query('SELECT id FROM lilka_schema_migration')).toHaveLength(2);
    } finally {
      await database.destroy();
    }
  });
});
