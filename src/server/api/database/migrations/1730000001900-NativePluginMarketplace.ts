import type { MigrationInterface, QueryRunner } from 'typeorm';

export class NativePluginMarketplace1730000001900 implements MigrationInterface {
  name = 'NativePluginMarketplace1730000001900';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "marketplace_package_submission" ADD COLUMN IF NOT EXISTS "pluginMetadata" jsonb NOT NULL DEFAULT '{}'`);
    await q.query(`ALTER TABLE "marketplace_listing_version" ADD COLUMN IF NOT EXISTS "pluginMetadata" jsonb NOT NULL DEFAULT '{}'`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "marketplace_listing_version" DROP COLUMN IF EXISTS "pluginMetadata"`);
    await q.query(`ALTER TABLE "marketplace_package_submission" DROP COLUMN IF EXISTS "pluginMetadata"`);
  }
}
