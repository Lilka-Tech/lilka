import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ToolMarketplaceArtifacts1730000002000 implements MigrationInterface {
  name = 'ToolMarketplaceArtifacts1730000002000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "marketplace_package_submission" ADD COLUMN IF NOT EXISTS "artifactType" varchar NOT NULL DEFAULT 'plugin'`);
    await queryRunner.query(`ALTER TABLE "marketplace_listing_version" ADD COLUMN IF NOT EXISTS "artifactType" varchar NOT NULL DEFAULT 'plugin'`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_listing_artifact_type_status" ON "marketplace_listing_version" ("artifactType", "status")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_marketplace_listing_artifact_type_status"`);
    await queryRunner.query(`ALTER TABLE "marketplace_listing_version" DROP COLUMN IF EXISTS "artifactType"`);
    await queryRunner.query(`ALTER TABLE "marketplace_package_submission" DROP COLUMN IF EXISTS "artifactType"`);
  }
}
