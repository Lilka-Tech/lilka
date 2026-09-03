import type { MigrationInterface, QueryRunner } from 'typeorm';

export class UserPreferencesRevision1730000002100 implements MigrationInterface {
  name = 'UserPreferencesRevision1730000002100';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "marketplace_user_entity" ADD COLUMN IF NOT EXISTS "preferencesRevision" integer NOT NULL DEFAULT 0');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "marketplace_user_entity" DROP COLUMN IF EXISTS "preferencesRevision"');
  }
}
