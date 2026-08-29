import type { MigrationInterface, QueryRunner } from 'typeorm';
export class PaidMarketplaceSchema1730000001300 implements MigrationInterface {
  name = 'PaidMarketplaceSchema1730000001300';
  async up(q: QueryRunner): Promise<void> {
    await q.query(
      `CREATE TABLE "marketplace_listing_version" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "artifactRef" varchar NOT NULL, "version" varchar NOT NULL, "sellerTenantId" uuid NOT NULL, "digest" varchar NOT NULL, "priceMinor" integer NOT NULL, "currency" varchar(3) NOT NULL, "licenseCode" varchar NOT NULL, "permissions" jsonb NOT NULL DEFAULT '{}', "support" jsonb NOT NULL DEFAULT '{}', "status" varchar NOT NULL DEFAULT 'draft', "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "publishedAt" TIMESTAMPTZ, CONSTRAINT "PK_marketplace_listing_version" PRIMARY KEY ("id"), CONSTRAINT "UQ_marketplace_listing_version" UNIQUE ("artifactRef", "version"))`,
    );
    await q.query(
      `CREATE TABLE "marketplace_seller_account" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL UNIQUE, "providerAccountId" varchar UNIQUE, "country" varchar(2) NOT NULL, "onboardingStatus" varchar NOT NULL DEFAULT 'pending', "capabilities" jsonb NOT NULL DEFAULT '[]', "termsVersion" varchar, "termsAcceptedAt" TIMESTAMPTZ, "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_marketplace_seller_account" PRIMARY KEY ("id"))`,
    );
    await q.query(
      `CREATE TABLE "marketplace_fee_policy" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "code" varchar NOT NULL, "version" integer NOT NULL, "basisPoints" integer NOT NULL, "minimumMinor" integer NOT NULL DEFAULT 0, "effectiveAt" TIMESTAMPTZ NOT NULL, "active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_marketplace_fee_policy" PRIMARY KEY ("id"), CONSTRAINT "UQ_marketplace_fee_policy" UNIQUE ("code", "version"))`,
    );
    await q.query(
      `CREATE TABLE "marketplace_order" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "buyerTenantId" uuid NOT NULL, "sellerTenantId" uuid NOT NULL, "listingVersionId" uuid NOT NULL, "idempotencyKey" varchar NOT NULL, "status" varchar NOT NULL, "grossMinor" integer NOT NULL, "platformFeeMinor" integer NOT NULL, "sellerPayableMinor" integer NOT NULL, "currency" varchar(3) NOT NULL, "commercialSnapshot" jsonb NOT NULL, "providerCheckoutId" varchar, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_marketplace_order" PRIMARY KEY ("id"), CONSTRAINT "UQ_marketplace_order_idempotency" UNIQUE ("buyerTenantId", "idempotencyKey"))`,
    );
    await q.query(
      `CREATE TABLE "marketplace_payment" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "orderId" uuid NOT NULL, "providerPaymentId" varchar NOT NULL UNIQUE, "status" varchar NOT NULL, "processorFeeMinor" integer NOT NULL DEFAULT 0, "providerCreatedAt" TIMESTAMPTZ NOT NULL, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_marketplace_payment" PRIMARY KEY ("id"))`,
    );
    await q.query(
      `CREATE TABLE "marketplace_ledger_entry" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "transactionId" varchar NOT NULL, "orderId" uuid NOT NULL, "account" varchar NOT NULL, "direction" varchar NOT NULL, "amountMinor" integer NOT NULL, "currency" varchar(3) NOT NULL, "kind" varchar NOT NULL, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_marketplace_ledger_entry" PRIMARY KEY ("id"), CONSTRAINT "UQ_marketplace_ledger_entry" UNIQUE ("transactionId", "account", "direction"))`,
    );
    await q.query(
      `CREATE TABLE "marketplace_purchase_entitlement" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "buyerTenantId" uuid NOT NULL, "listingVersionId" uuid NOT NULL, "orderId" uuid NOT NULL, "paymentId" uuid NOT NULL, "status" varchar NOT NULL DEFAULT 'active', "reason" varchar, "grantedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "revokedAt" TIMESTAMPTZ, CONSTRAINT "PK_marketplace_purchase_entitlement" PRIMARY KEY ("id"))`,
    );
    await q.query(`CREATE INDEX "IDX_marketplace_entitlement_access" ON "marketplace_purchase_entitlement" ("buyerTenantId", "listingVersionId")`);
    await q.query(
      `CREATE TABLE "marketplace_payout" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "sellerTenantId" uuid NOT NULL, "idempotencyKey" varchar NOT NULL, "amountMinor" integer NOT NULL, "currency" varchar(3) NOT NULL, "status" varchar NOT NULL DEFAULT 'pending', "providerPayoutId" varchar, "failureCode" varchar, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_marketplace_payout" PRIMARY KEY ("id"), CONSTRAINT "UQ_marketplace_payout" UNIQUE ("sellerTenantId", "idempotencyKey"))`,
    );
    await q.query(
      `CREATE TABLE "marketplace_moderation_case" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "listingVersionId" uuid NOT NULL, "reporterTenantId" uuid, "reasonCode" varchar NOT NULL, "details" text, "status" varchar NOT NULL DEFAULT 'open', "decision" varchar, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_marketplace_moderation_case" PRIMARY KEY ("id"))`,
    );
    await q.query(
      `CREATE TABLE "tenant_api_key" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "name" varchar NOT NULL, "prefix" varchar NOT NULL, "secretHash" varchar NOT NULL, "scopes" jsonb NOT NULL, "expiresAt" TIMESTAMPTZ, "revokedAt" TIMESTAMPTZ, "lastUsedAt" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_tenant_api_key" PRIMARY KEY ("id"))`,
    );
    await q.query(`CREATE INDEX "IDX_tenant_api_key_prefix" ON "tenant_api_key" ("tenantId", "prefix")`);
  }
  async down(q: QueryRunner): Promise<void> {
    for (const table of [
      'tenant_api_key',
      'marketplace_moderation_case',
      'marketplace_payout',
      'marketplace_purchase_entitlement',
      'marketplace_ledger_entry',
      'marketplace_payment',
      'marketplace_order',
      'marketplace_fee_policy',
      'marketplace_seller_account',
      'marketplace_listing_version',
    ])
      await q.query(`DROP TABLE IF EXISTS "${table}"`);
  }
}
