import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CloudHarnessExecutionState1730000002300 implements MigrationInterface {
  name = 'CloudHarnessExecutionState1730000002300';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "cloud_harness_session" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "runId" uuid NOT NULL UNIQUE REFERENCES "cloud_run"("id") ON DELETE CASCADE,
        "taskId" uuid NOT NULL REFERENCES "cloud_task"("id") ON DELETE CASCADE,
        "projectId" uuid NOT NULL,
        "bundleDigest" varchar NOT NULL,
        "workspaceRef" varchar,
        "status" varchar NOT NULL DEFAULT 'bootstrapping',
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_cloud_harness_session_task" ON "cloud_harness_session" ("taskId")`);
    await queryRunner.query(`CREATE INDEX "IDX_cloud_harness_session_project" ON "cloud_harness_session" ("projectId", "status")`);
    await queryRunner.query(
      `CREATE TABLE "cloud_harness_checkpoint" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "sessionId" uuid NOT NULL REFERENCES "cloud_harness_session"("id") ON DELETE CASCADE,
        "stepId" varchar NOT NULL,
        "payload" jsonb NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_cloud_harness_checkpoint_session" ON "cloud_harness_checkpoint" ("sessionId", "createdAt")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "cloud_harness_checkpoint"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "cloud_harness_session"`);
  }
}
