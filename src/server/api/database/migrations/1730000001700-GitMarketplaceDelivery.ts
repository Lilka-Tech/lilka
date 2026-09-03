import type { MigrationInterface, QueryRunner } from 'typeorm';

export class GitMarketplaceDelivery1730000001700 implements MigrationInterface {
  name = 'GitMarketplaceDelivery1730000001700';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "marketplace_listing_version" ADD COLUMN IF NOT EXISTS "objectKey" varchar`);
    await q.query(
      `CREATE TABLE IF NOT EXISTS "marketplace_package_submission" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "sellerTenantId" uuid NOT NULL, "idempotencyKey" varchar NOT NULL, "artifactRef" varchar NOT NULL, "version" varchar NOT NULL, "declaredDigest" varchar NOT NULL, "commercial" jsonb NOT NULL DEFAULT '{}', "temporaryObjectKey" varchar NOT NULL, "immutableObjectKey" varchar, "etag" varchar, "size" integer, "status" varchar NOT NULL DEFAULT 'created', "error" text, "listingVersionId" uuid, "publicationRef" varchar, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE("sellerTenantId", "idempotencyKey"))`,
    );
    await q.query(
      `CREATE TABLE IF NOT EXISTS "marketplace_download_ticket" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" uuid NOT NULL, "listingVersionId" uuid NOT NULL, "digest" varchar NOT NULL, "objectKey" varchar NOT NULL, "tokenHash" varchar(64) NOT NULL UNIQUE, "expiresAt" TIMESTAMPTZ NOT NULL, "consumedAt" TIMESTAMPTZ, "completedAt" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now())`,
    );
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "marketplace_download_ticket"`);
    await q.query(`DROP TABLE IF EXISTS "marketplace_package_submission"`);
    await q.query(`ALTER TABLE "marketplace_listing_version" DROP COLUMN IF EXISTS "objectKey"`);
  }
}
