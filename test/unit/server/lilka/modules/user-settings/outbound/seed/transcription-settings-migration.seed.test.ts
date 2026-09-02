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
});
