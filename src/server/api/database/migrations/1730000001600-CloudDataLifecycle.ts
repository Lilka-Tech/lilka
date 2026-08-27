import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CloudDataLifecycle1730000001600 implements MigrationInterface {
  name = 'CloudDataLifecycle1730000001600';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "cloud_legal_hold" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL REFERENCES "api_tenant"("id") ON DELETE RESTRICT,
      "reason" text NOT NULL, "actorId" varchar NOT NULL, "expiresAt" TIMESTAMPTZ, "liftedAt" TIMESTAMPTZ,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await q.query(`CREATE INDEX "IDX_cloud_legal_hold_active" ON "cloud_legal_hold" ("tenantId", "expiresAt") WHERE "liftedAt" IS NULL`);
    await q.query(`CREATE TABLE "cloud_data_deletion_request" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL REFERENCES "api_tenant"("id") ON DELETE RESTRICT,
      "requestedBy" varchar NOT NULL, "status" varchar NOT NULL DEFAULT 'pending', "scheduledAt" TIMESTAMPTZ NOT NULL,
      "completedAt" TIMESTAMPTZ, "failureCode" varchar, "report" jsonb, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await q.query(`CREATE UNIQUE INDEX "UQ_cloud_deletion_pending" ON "cloud_data_deletion_request" ("tenantId") WHERE status IN ('pending','processing')`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "cloud_data_deletion_request"`);
    await q.query(`DROP TABLE IF EXISTS "cloud_legal_hold"`);
  }
}
