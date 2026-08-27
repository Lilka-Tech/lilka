import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CloudAutomationSchema1730000001000 implements MigrationInterface {
  name = 'CloudAutomationSchema1730000001000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "cloud_webhook_endpoint" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "publicId" varchar NOT NULL, "deploymentRevisionId" uuid NOT NULL, "provider" varchar NOT NULL DEFAULT 'generic', "status" varchar NOT NULL DEFAULT 'inactive', "secretHash" varchar NOT NULL, "previousSecretHash" varchar, "previousSecretExpiresAt" TIMESTAMPTZ, "mapping" jsonb NOT NULL DEFAULT '{}', "schema" jsonb, "callback" jsonb, "retentionDays" integer NOT NULL DEFAULT 30, "deletedAt" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_cloud_webhook_endpoint" PRIMARY KEY ("id"), CONSTRAINT "UQ_cloud_webhook_public" UNIQUE ("tenantId", "publicId"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_webhook_delivery" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "endpointId" uuid NOT NULL, "correlationId" uuid NOT NULL, "idempotencyKey" varchar NOT NULL, "status" varchar NOT NULL DEFAULT 'accepted', "payload" jsonb NOT NULL, "canonicalInput" jsonb, "runId" uuid, "failureCode" varchar, "mapperVersion" integer NOT NULL DEFAULT 1, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_cloud_webhook_delivery" PRIMARY KEY ("id"), CONSTRAINT "UQ_cloud_delivery_idempotency" UNIQUE ("endpointId", "idempotencyKey"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_secret_metadata" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "name" varchar NOT NULL, "vaultRef" varchar NOT NULL, "version" integer NOT NULL DEFAULT 1, "status" varchar NOT NULL DEFAULT 'active', "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_cloud_secret_metadata" PRIMARY KEY ("id"), CONSTRAINT "UQ_cloud_secret_name" UNIQUE ("tenantId", "name"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_secret_binding" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "deploymentRevisionId" uuid NOT NULL, "logicalName" varchar NOT NULL, "secretMetadataId" uuid NOT NULL, "required" boolean NOT NULL DEFAULT true, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_cloud_secret_binding" PRIMARY KEY ("id"), CONSTRAINT "UQ_cloud_secret_binding" UNIQUE ("tenantId", "deploymentRevisionId", "logicalName"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_audit_event" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid, "correlationId" uuid NOT NULL, "action" varchar NOT NULL, "actorId" varchar NOT NULL, "details" jsonb NOT NULL DEFAULT '{}', "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_cloud_audit_event" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_cloud_audit_correlation" ON "cloud_audit_event" ("tenantId", "correlationId")`);
    await queryRunner.query(
      `CREATE TABLE "cloud_kill_switch" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "scopeType" varchar NOT NULL, "scopeId" varchar NOT NULL, "reason" varchar NOT NULL, "actorId" varchar NOT NULL, "ticket" varchar, "expiresAt" TIMESTAMPTZ, "liftedAt" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_cloud_kill_switch" PRIMARY KEY ("id"), CONSTRAINT "UQ_cloud_kill_scope" UNIQUE ("scopeType", "scopeId"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_dead_letter" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "stage" varchar NOT NULL, "sourceId" varchar NOT NULL, "reasonCode" varchar NOT NULL, "envelope" jsonb NOT NULL, "status" varchar NOT NULL DEFAULT 'pending', "replayCount" integer NOT NULL DEFAULT 0, "dispositionReason" varchar, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_cloud_dead_letter" PRIMARY KEY ("id"), CONSTRAINT "UQ_cloud_dlq_source" UNIQUE ("stage", "sourceId"))`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of [
      'cloud_dead_letter',
      'cloud_kill_switch',
      'cloud_audit_event',
      'cloud_secret_binding',
      'cloud_secret_metadata',
      'cloud_webhook_delivery',
      'cloud_webhook_endpoint',
    ])
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}"`);
  }
}
