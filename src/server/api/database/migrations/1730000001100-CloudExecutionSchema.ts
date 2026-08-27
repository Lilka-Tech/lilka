import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CloudExecutionSchema1730000001100 implements MigrationInterface {
  name = 'CloudExecutionSchema1730000001100';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "cloud_artifact" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "digest" varchar NOT NULL UNIQUE, "publisherId" varchar NOT NULL, "manifest" jsonb NOT NULL, "snapshot" jsonb NOT NULL, "validationReport" jsonb NOT NULL, "status" varchar NOT NULL DEFAULT 'pending', "suspendedAt" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now())`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_deployment" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "name" varchar NOT NULL, "status" varchar NOT NULL DEFAULT 'draft', "activeRevisionId" uuid, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE ("tenantId", "name"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_deployment_revision" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "deploymentId" uuid NOT NULL REFERENCES "cloud_deployment"("id") ON DELETE CASCADE, "tenantId" uuid NOT NULL, "revision" integer NOT NULL, "artifactDigest" varchar NOT NULL REFERENCES "cloud_artifact"("digest"), "targetKind" varchar NOT NULL, "policy" jsonb NOT NULL, "bindings" jsonb NOT NULL, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE ("deploymentId", "revision"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "cloud_deployment" ADD CONSTRAINT "FK_cloud_deployment_active_revision" FOREIGN KEY ("activeRevisionId") REFERENCES "cloud_deployment_revision"("id")`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_run" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "deploymentId" uuid NOT NULL, "deploymentRevisionId" uuid NOT NULL REFERENCES "cloud_deployment_revision"("id"), "artifactDigest" varchar NOT NULL, "idempotencyKey" varchar NOT NULL, "trigger" jsonb NOT NULL, "inputRef" varchar NOT NULL, "status" varchar NOT NULL DEFAULT 'queued', "outcome" jsonb, "cancelRequestedAt" TIMESTAMPTZ, "terminalAt" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE ("tenantId", "idempotencyKey"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_run_attempt" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "runId" uuid NOT NULL REFERENCES "cloud_run"("id") ON DELETE CASCADE, "number" integer NOT NULL, "status" varchar NOT NULL, "leaseOwner" varchar NOT NULL, "leaseExpiresAt" TIMESTAMPTZ NOT NULL, "sandboxId" varchar, "usage" jsonb, "errorCode" varchar, "startedAt" TIMESTAMPTZ, "terminalAt" TIMESTAMPTZ, UNIQUE ("runId", "number"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_run_outbox" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "schemaVersion" integer NOT NULL, "tenantId" uuid NOT NULL, "runId" uuid NOT NULL UNIQUE REFERENCES "cloud_run"("id") ON DELETE CASCADE, "priority" integer NOT NULL DEFAULT 0, "availableAt" TIMESTAMPTZ NOT NULL, "publishedAt" TIMESTAMPTZ, "deadLetteredAt" TIMESTAMPTZ, "attempts" integer NOT NULL DEFAULT 0)`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_run_event" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "runId" uuid NOT NULL REFERENCES "cloud_run"("id") ON DELETE CASCADE, "sequence" integer NOT NULL, "type" varchar NOT NULL, "payload" jsonb NOT NULL, "occurredAt" TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE ("runId", "sequence"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_run_artifact" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "runId" uuid NOT NULL REFERENCES "cloud_run"("id") ON DELETE CASCADE, "tenantId" uuid NOT NULL, "name" varchar NOT NULL, "objectKey" varchar NOT NULL UNIQUE, "checksum" varchar NOT NULL, "size" bigint NOT NULL, "mimeType" varchar NOT NULL, "status" varchar NOT NULL, "expiresAt" TIMESTAMPTZ)`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_cloud_run_dispatch" ON "cloud_run" ("status", "tenantId", "createdAt")`);
    await queryRunner.query(`CREATE INDEX "IDX_cloud_attempt_lease" ON "cloud_run_attempt" ("status", "leaseExpiresAt")`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "cloud_deployment" DROP CONSTRAINT IF EXISTS "FK_cloud_deployment_active_revision"`);
    for (const table of [
      'cloud_run_artifact',
      'cloud_run_event',
      'cloud_run_outbox',
      'cloud_run_attempt',
      'cloud_run',
      'cloud_deployment_revision',
      'cloud_deployment',
      'cloud_artifact',
    ])
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}"`);
  }
}
