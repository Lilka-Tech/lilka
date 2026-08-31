import type { MigrationInterface, QueryRunner } from 'typeorm';

export class UserMemorySchema1730000001800 implements MigrationInterface {
  name = 'UserMemorySchema1730000001800';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "marketplace_user_entity" ADD COLUMN IF NOT EXISTS "memorySnapshot" text');
    await queryRunner.query('ALTER TABLE "marketplace_user_entity" ADD COLUMN IF NOT EXISTS "memoryRevision" integer NOT NULL DEFAULT 0');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "marketplace_user_entity" DROP COLUMN IF EXISTS "memoryRevision"');
    await queryRunner.query('ALTER TABLE "marketplace_user_entity" DROP COLUMN IF EXISTS "memorySnapshot"');
  }
}
