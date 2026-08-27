import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds cross-module constraints only after tenancy, execution and marketplace tables exist. */
export class CloudIntegrityAndCallbacks1730000001400 implements MigrationInterface {
  name = 'CloudIntegrityAndCallbacks1730000001400';

  async up(q: QueryRunner): Promise<void> {
    const tenantTables = [
      'cloud_deployment',
      'cloud_deployment_revision',
      'cloud_run',
      'cloud_run_artifact',
      'cloud_webhook_endpoint',
      'cloud_webhook_delivery',
      'cloud_secret_metadata',
      'cloud_secret_binding',
      'cloud_dead_letter',
      'billing_customer',
      'billing_subscription',
      'billing_usage_event',
      'billing_quota_reservation',
      'marketplace_listing_version',
      'marketplace_seller_account',
      'marketplace_order',
      'marketplace_purchase_entitlement',
      'marketplace_payout',
      'tenant_api_key',
    ];
    for (const table of tenantTables) {
      const column =
        table === 'marketplace_listing_version' || table === 'marketplace_order' || table === 'marketplace_payout'
          ? table === 'marketplace_order'
            ? 'buyerTenantId'
            : table === 'marketplace_listing_version'
              ? 'sellerTenantId'
              : 'sellerTenantId'
          : table === 'marketplace_purchase_entitlement'
            ? 'buyerTenantId'
            : 'tenantId';
      await q.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "FK_${table}_${column}" FOREIGN KEY ("${column}") REFERENCES "api_tenant"("id") ON DELETE RESTRICT NOT VALID`,
      );
      await q.query(`ALTER TABLE "${table}" VALIDATE CONSTRAINT "FK_${table}_${column}"`);
    }
    await q.query(
      `ALTER TABLE "marketplace_order" ADD CONSTRAINT "FK_marketplace_order_sellerTenantId" FOREIGN KEY ("sellerTenantId") REFERENCES "api_tenant"("id") ON DELETE RESTRICT NOT VALID`,
    );
    await q.query(`ALTER TABLE "marketplace_order" VALIDATE CONSTRAINT "FK_marketplace_order_sellerTenantId"`);
    await q.query(
      `ALTER TABLE "cloud_webhook_endpoint" ADD CONSTRAINT "FK_cloud_webhook_revision" FOREIGN KEY ("deploymentRevisionId") REFERENCES "cloud_deployment_revision"("id") ON DELETE RESTRICT NOT VALID`,
    );
    await q.query(`ALTER TABLE "cloud_webhook_endpoint" VALIDATE CONSTRAINT "FK_cloud_webhook_revision"`);
    await q.query(
      `ALTER TABLE "cloud_webhook_delivery" ADD CONSTRAINT "FK_cloud_delivery_endpoint" FOREIGN KEY ("endpointId") REFERENCES "cloud_webhook_endpoint"("id") ON DELETE CASCADE NOT VALID`,
    );
    await q.query(`ALTER TABLE "cloud_webhook_delivery" VALIDATE CONSTRAINT "FK_cloud_delivery_endpoint"`);
    await q.query(
      `ALTER TABLE "cloud_webhook_delivery" ADD CONSTRAINT "FK_cloud_delivery_run" FOREIGN KEY ("runId") REFERENCES "cloud_run"("id") ON DELETE SET NULL NOT VALID`,
    );
    await q.query(`ALTER TABLE "cloud_webhook_delivery" VALIDATE CONSTRAINT "FK_cloud_delivery_run"`);
    await q.query(`CREATE TABLE "cloud_callback_delivery" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL REFERENCES "api_tenant"("id") ON DELETE RESTRICT,
      "runId" uuid NOT NULL REFERENCES "cloud_run"("id") ON DELETE CASCADE, "endpointId" uuid REFERENCES "cloud_webhook_endpoint"("id") ON DELETE SET NULL,
      "targetUrl" varchar NOT NULL, "status" varchar NOT NULL DEFAULT 'pending', "attempts" integer NOT NULL DEFAULT 0,
      "availableAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "lastStatusCode" integer, "lastErrorCode" varchar,
      "leaseOwner" varchar, "leaseExpiresAt" TIMESTAMPTZ, "deliveredAt" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT "UQ_cloud_callback_run_target" UNIQUE ("runId", "targetUrl"))`);
    await q.query(`CREATE INDEX "IDX_cloud_callback_dispatch" ON "cloud_callback_delivery" ("status", "availableAt")`);
    await q.query(`CREATE INDEX "IDX_cloud_outbox_available" ON "cloud_run_outbox" ("availableAt", priority) WHERE "deadLetteredAt" IS NULL`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_cloud_outbox_available"`);
    await q.query(`DROP TABLE IF EXISTS "cloud_callback_delivery"`);
    await q.query(`ALTER TABLE "cloud_webhook_delivery" DROP CONSTRAINT IF EXISTS "FK_cloud_delivery_run"`);
    await q.query(`ALTER TABLE "cloud_webhook_delivery" DROP CONSTRAINT IF EXISTS "FK_cloud_delivery_endpoint"`);
    await q.query(`ALTER TABLE "cloud_webhook_endpoint" DROP CONSTRAINT IF EXISTS "FK_cloud_webhook_revision"`);
    await q.query(`ALTER TABLE "marketplace_order" DROP CONSTRAINT IF EXISTS "FK_marketplace_order_sellerTenantId"`);
    const constraints = [
      ['cloud_deployment', 'tenantId'],
      ['cloud_deployment_revision', 'tenantId'],
      ['cloud_run', 'tenantId'],
      ['cloud_run_artifact', 'tenantId'],
      ['cloud_webhook_endpoint', 'tenantId'],
      ['cloud_webhook_delivery', 'tenantId'],
      ['cloud_secret_metadata', 'tenantId'],
      ['cloud_secret_binding', 'tenantId'],
      ['cloud_dead_letter', 'tenantId'],
      ['billing_customer', 'tenantId'],
      ['billing_subscription', 'tenantId'],
      ['billing_usage_event', 'tenantId'],
      ['billing_quota_reservation', 'tenantId'],
      ['marketplace_listing_version', 'sellerTenantId'],
      ['marketplace_seller_account', 'tenantId'],
      ['marketplace_order', 'buyerTenantId'],
      ['marketplace_purchase_entitlement', 'buyerTenantId'],
      ['marketplace_payout', 'sellerTenantId'],
      ['tenant_api_key', 'tenantId'],
    ];
    for (const [table, column] of constraints) await q.query(`ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "FK_${table}_${column}"`);
  }
}
