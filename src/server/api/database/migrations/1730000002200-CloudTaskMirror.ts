import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CloudTaskMirror1730000002200 implements MigrationInterface {
  name = 'CloudTaskMirror1730000002200';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "cloud_webhook_endpoint" ADD COLUMN IF NOT EXISTS "projectId" uuid`);
    await queryRunner.query(`ALTER TABLE "cloud_webhook_endpoint" ADD COLUMN IF NOT EXISTS "agencyId" uuid`);
    await queryRunner.query(
      `CREATE TABLE "cloud_task" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL,
        "projectId" uuid NOT NULL,
        "agencyId" uuid NOT NULL,
        "cloudRunId" uuid NOT NULL UNIQUE REFERENCES "cloud_run"("id") ON DELETE CASCADE,
        "status" varchar NOT NULL DEFAULT 'pending',
        "executionVenue" varchar NOT NULL DEFAULT 'cloud',
        "trigger" jsonb NOT NULL,
        "output" text,
        "terminalAt" TIMESTAMPTZ,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_cloud_task_agency" ON "cloud_task" ("tenantId", "agencyId", "status", "createdAt")`);
    await queryRunner.query(`CREATE INDEX "IDX_cloud_task_project" ON "cloud_task" ("tenantId", "projectId", "createdAt")`);
    await queryRunner.query(
      `CREATE TABLE "cloud_task_comment" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL,
        "taskId" uuid NOT NULL REFERENCES "cloud_task"("id") ON DELETE CASCADE,
        "stepId" uuid,
        "authorType" varchar NOT NULL DEFAULT 'agent',
        "authorName" varchar,
        "body" text NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_cloud_task_comment_task" ON "cloud_task_comment" ("taskId", "createdAt")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "cloud_task_comment"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "cloud_task"`);
    await queryRunner.query(`ALTER TABLE "cloud_webhook_endpoint" DROP COLUMN IF EXISTS "agencyId"`);
    await queryRunner.query(`ALTER TABLE "cloud_webhook_endpoint" DROP COLUMN IF EXISTS "projectId"`);
  }
}
