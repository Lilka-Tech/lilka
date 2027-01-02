import type { MigrationInterface, QueryRunner } from 'typeorm';

export class PapersLocaleSupport1730000003300 implements MigrationInterface {
  name = 'PapersLocaleSupport1730000003300';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "api_paper" ADD COLUMN "locale" character varying(16) NOT NULL DEFAULT 'pt-BR'`);
    await queryRunner.query(`ALTER TABLE "api_paper" ADD COLUMN "translationKey" character varying(140)`);
    await queryRunner.query(`
      UPDATE "api_paper"
      SET "translationKey" = 'harness-multiplier', "locale" = 'pt-BR'
      WHERE "slug" = 'harness-como-multiplicador-de-modelos' AND "translationKey" IS NULL
    `);
    await queryRunner.query(`
      UPDATE "api_paper"
      SET "translationKey" = 'processes-and-people', "locale" = 'pt-BR'
      WHERE "slug" = 'processos-e-pessoas-na-era-da-ia' AND "translationKey" IS NULL
    `);
    await queryRunner.query(`CREATE INDEX "IDX_api_paper_locale_status_publishedAt" ON "api_paper" ("locale", "status", "publishedAt")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_api_paper_translationKey_locale" ON "api_paper" ("translationKey", "locale")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_api_paper_translationKey_locale"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_api_paper_locale_status_publishedAt"`);
    await queryRunner.query(`ALTER TABLE "api_paper" DROP COLUMN IF EXISTS "translationKey"`);
    await queryRunner.query(`ALTER TABLE "api_paper" DROP COLUMN IF EXISTS "locale"`);
  }
}
