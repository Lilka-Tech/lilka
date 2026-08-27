import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CloudTenancyBilling1730000001200 implements MigrationInterface {
  name = 'CloudTenancyBilling1730000001200';
  async up(q: QueryRunner) {
    await q.query(
      `CREATE TABLE "api_tenant" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "slug" varchar(80) NOT NULL UNIQUE, "name" varchar(120) NOT NULL, "type" varchar NOT NULL, "status" varchar NOT NULL DEFAULT 'active', "personalOwnerId" uuid UNIQUE, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_api_tenant" PRIMARY KEY ("id"), CONSTRAINT "FK_api_tenant_owner" FOREIGN KEY ("personalOwnerId") REFERENCES "marketplace_user_entity"("id") ON DELETE RESTRICT)`,
    );
    await q.query(
      `CREATE TABLE "api_tenant_member" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "userId" uuid NOT NULL, "role" varchar NOT NULL DEFAULT 'member', "joinedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_api_tenant_member" PRIMARY KEY ("id"), CONSTRAINT "UQ_api_tenant_member" UNIQUE ("tenantId", "userId"), CONSTRAINT "FK_api_tenant_member_tenant" FOREIGN KEY ("tenantId") REFERENCES "api_tenant"("id") ON DELETE CASCADE, CONSTRAINT "FK_api_tenant_member_user" FOREIGN KEY ("userId") REFERENCES "marketplace_user_entity"("id") ON DELETE CASCADE)`,
    );
    await q.query(
      `CREATE TABLE "api_tenant_invite" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "email" varchar NOT NULL, "tokenHash" varchar NOT NULL UNIQUE, "role" varchar NOT NULL, "createdById" uuid NOT NULL, "expiresAt" TIMESTAMPTZ NOT NULL, "acceptedAt" TIMESTAMPTZ, "revokedAt" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_api_tenant_invite" PRIMARY KEY ("id"), CONSTRAINT "FK_api_tenant_invite_tenant" FOREIGN KEY ("tenantId") REFERENCES "api_tenant"("id") ON DELETE CASCADE)`,
    );
    await q.query(
      `CREATE TABLE "api_tenant_audit_event" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "actorUserId" uuid NOT NULL, "action" varchar NOT NULL, "details" text, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_api_tenant_audit_event" PRIMARY KEY ("id"))`,
    );
    await q.query(
      `INSERT INTO "api_tenant" ("slug", "name", "type", "personalOwnerId") SELECT 'personal-' || "id"::text, "displayName" || '''s workspace', 'personal', "id" FROM "marketplace_user_entity" ON CONFLICT ("personalOwnerId") DO NOTHING`,
    );
    await q.query(
      `INSERT INTO "api_tenant_member" ("tenantId", "userId", "role") SELECT "id", "personalOwnerId", 'owner' FROM "api_tenant" WHERE "personalOwnerId" IS NOT NULL ON CONFLICT ("tenantId", "userId") DO NOTHING`,
    );
    await q.query(`ALTER TABLE "api_project" ADD COLUMN "tenantId" uuid`);
    await q.query(`UPDATE "api_project" p SET "tenantId" = t."id" FROM "api_tenant" t WHERE t."personalOwnerId" = p."ownerId"`);
    await q.query(`ALTER TABLE "api_project" ALTER COLUMN "tenantId" SET NOT NULL`);
    await q.query(`ALTER TABLE "api_project" ADD CONSTRAINT "FK_api_project_tenant" FOREIGN KEY ("tenantId") REFERENCES "api_tenant"("id") ON DELETE RESTRICT`);
    await q.query(`CREATE INDEX "IDX_api_project_tenant" ON "api_project" ("tenantId", "updatedAt")`);
    await q.query(
      `CREATE TABLE "billing_plan" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "code" varchar NOT NULL, "version" integer NOT NULL, "name" varchar NOT NULL, "capabilities" text NOT NULL, "limits" text NOT NULL, "active" boolean NOT NULL DEFAULT true, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_billing_plan" PRIMARY KEY ("id"), CONSTRAINT "UQ_billing_plan_version" UNIQUE ("code", "version"))`,
    );
    await q.query(
      `CREATE TABLE "billing_customer" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL UNIQUE, "providerCustomerId" varchar UNIQUE, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_billing_customer" PRIMARY KEY ("id"))`,
    );
    await q.query(
      `CREATE TABLE "billing_subscription" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "planId" uuid NOT NULL, "providerSubscriptionId" varchar UNIQUE, "status" varchar NOT NULL, "effectiveAt" TIMESTAMPTZ NOT NULL, "currentPeriodEnd" TIMESTAMPTZ, "gracePeriodEnd" TIMESTAMPTZ, "canceledAt" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_billing_subscription" PRIMARY KEY ("id"))`,
    );
    await q.query(
      `CREATE TABLE "billing_event_inbox" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "providerEventId" varchar NOT NULL UNIQUE, "type" varchar NOT NULL, "tenantId" uuid, "providerCreatedAt" TIMESTAMPTZ NOT NULL, "payload" text NOT NULL, "status" varchar NOT NULL DEFAULT 'pending', "attempts" integer NOT NULL DEFAULT 0, "error" text, "processedAt" TIMESTAMPTZ, "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_billing_event_inbox" PRIMARY KEY ("id"))`,
    );
    await q.query(
      `CREATE TABLE "billing_usage_event" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "idempotencyKey" varchar NOT NULL UNIQUE, "tenantId" uuid NOT NULL, "runId" uuid, "metric" varchar NOT NULL, "quantity" bigint NOT NULL, "costCents" integer NOT NULL DEFAULT 0, "occurredAt" TIMESTAMPTZ NOT NULL, "correctionOfId" uuid, "metadata" text, "recordedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_billing_usage_event" PRIMARY KEY ("id"))`,
    );
    await q.query(`CREATE INDEX "IDX_billing_usage_tenant_period" ON "billing_usage_event" ("tenantId", "occurredAt")`);
    await q.query(
      `CREATE TABLE "billing_quota_reservation" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "idempotencyKey" varchar NOT NULL UNIQUE, "tenantId" uuid NOT NULL, "resource" varchar NOT NULL, "status" varchar NOT NULL DEFAULT 'active', "expiresAt" TIMESTAMPTZ NOT NULL, "releasedAt" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_billing_quota_reservation" PRIMARY KEY ("id"))`,
    );
  }
  async down(q: QueryRunner) {
    for (const table of ['billing_quota_reservation', 'billing_usage_event', 'billing_event_inbox', 'billing_subscription', 'billing_customer', 'billing_plan'])
      await q.query(`DROP TABLE IF EXISTS "${table}"`);
    await q.query(`ALTER TABLE "api_project" DROP COLUMN IF EXISTS "tenantId"`);
    for (const table of ['api_tenant_audit_event', 'api_tenant_invite', 'api_tenant_member', 'api_tenant']) await q.query(`DROP TABLE IF EXISTS "${table}"`);
  }
}
