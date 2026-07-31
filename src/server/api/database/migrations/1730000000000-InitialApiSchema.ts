import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialApiSchema1730000000000 implements MigrationInterface {
  name = 'InitialApiSchema1730000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`);

    await queryRunner.query(`
      CREATE TABLE "marketplace_user_entity" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "auth0Id" character varying NOT NULL,
        "displayName" character varying NOT NULL,
        "email" character varying NOT NULL,
        "avatarUrl" character varying,
        "bio" text,
        "defaultTemperature" double precision NOT NULL DEFAULT 0.7,
        "defaultTopP" double precision,
        "defaultPresencePenalty" double precision,
        "defaultFrequencyPenalty" double precision,
        "defaultTimeout" integer NOT NULL DEFAULT 120000,
        "preferences" text,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_marketplace_user_entity" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_marketplace_user_entity_auth0Id" UNIQUE ("auth0Id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "api_auth_session" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL,
        "tokenHash" character varying NOT NULL,
        "expiresAt" TIMESTAMPTZ NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "revokedAt" TIMESTAMPTZ,
        CONSTRAINT "PK_api_auth_session" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_api_auth_session_tokenHash" UNIQUE ("tokenHash"),
        CONSTRAINT "FK_api_auth_session_user" FOREIGN KEY ("userId") REFERENCES "marketplace_user_entity"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_api_auth_session_userId" ON "api_auth_session" ("userId")`);

    await queryRunner.query(`
      CREATE TABLE "api_project" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" character varying(100) NOT NULL,
        "emoji" character varying,
        "description" text,
        "visibility" character varying NOT NULL DEFAULT 'private',
        "ownerId" uuid NOT NULL,
        "snapshot" text NOT NULL,
        "version" integer NOT NULL DEFAULT 1,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_api_project" PRIMARY KEY ("id"),
        CONSTRAINT "FK_api_project_owner" FOREIGN KEY ("ownerId") REFERENCES "marketplace_user_entity"("id")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_api_project_ownerId" ON "api_project" ("ownerId")`);

    await queryRunner.query(`
      CREATE TABLE "api_project_member" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "projectId" uuid NOT NULL,
        "userId" uuid NOT NULL,
        "role" character varying NOT NULL DEFAULT 'editor',
        "joinedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_api_project_member" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_api_project_member_project_user" UNIQUE ("projectId", "userId"),
        CONSTRAINT "FK_api_project_member_project" FOREIGN KEY ("projectId") REFERENCES "api_project"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_api_project_member_user" FOREIGN KEY ("userId") REFERENCES "marketplace_user_entity"("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "api_project_invite" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "projectId" uuid NOT NULL,
        "tokenHash" character varying NOT NULL,
        "createdById" uuid NOT NULL,
        "role" character varying NOT NULL DEFAULT 'editor',
        "expiresAt" TIMESTAMPTZ NOT NULL,
        "revokedAt" TIMESTAMPTZ,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_api_project_invite" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_api_project_invite_tokenHash" UNIQUE ("tokenHash"),
        CONSTRAINT "FK_api_project_invite_project" FOREIGN KEY ("projectId") REFERENCES "api_project"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_api_project_invite_creator" FOREIGN KEY ("createdById") REFERENCES "marketplace_user_entity"("id")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_api_project_invite_projectId" ON "api_project_invite" ("projectId")`);

    await queryRunner.query(`
      CREATE TABLE "agency_catalog_entry_entity" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "ref" character varying NOT NULL,
        "name" character varying NOT NULL,
        "description" text NOT NULL,
        "type" character varying NOT NULL,
        "packageJson" text NOT NULL,
        "artifactId" character varying,
        "version" character varying,
        "publisherId" character varying NOT NULL,
        "price" integer NOT NULL DEFAULT 0,
        "currency" character varying NOT NULL DEFAULT 'USD',
        "status" character varying NOT NULL DEFAULT 'draft',
        "tags" text NOT NULL DEFAULT '[]',
        "downloadCount" integer NOT NULL DEFAULT 0,
        "publishedAt" TIMESTAMPTZ,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_agency_catalog_entry_entity" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_agency_catalog_entry_entity_ref" UNIQUE ("ref")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "skill_catalog_entry_entity" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "ref" character varying NOT NULL,
        "name" character varying NOT NULL,
        "description" text NOT NULL,
        "source" character varying NOT NULL,
        "files" text,
        "scripts" text,
        "artifactId" character varying,
        "version" character varying,
        "publisherId" character varying,
        "price" integer NOT NULL DEFAULT 0,
        "currency" character varying NOT NULL DEFAULT 'USD',
        "status" character varying NOT NULL DEFAULT 'published',
        "tags" text NOT NULL DEFAULT '[]',
        "downloadCount" integer NOT NULL DEFAULT 0,
        "publishedAt" TIMESTAMPTZ,
        "lastIndexedAt" TIMESTAMPTZ,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_skill_catalog_entry_entity" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_skill_catalog_entry_entity_ref" UNIQUE ("ref")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "published_catalog_artifact_entity" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "artifactKey" character varying NOT NULL,
        "ref" character varying NOT NULL,
        "kind" character varying NOT NULL,
        "version" character varying,
        "publisherId" character varying NOT NULL,
        "payload" text NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_published_catalog_artifact_entity" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_published_catalog_artifact_entity_artifactKey" UNIQUE ("artifactKey")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "catalog_entitlement_entity" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "ref" character varying NOT NULL,
        "userId" character varying NOT NULL,
        "source" character varying NOT NULL DEFAULT 'share',
        "grantedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_catalog_entitlement_entity" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "IDX_catalog_entitlement_entity_ref_userId"
      ON "catalog_entitlement_entity" ("ref", "userId")
    `);

    await queryRunner.query(`
      CREATE TABLE "marketplace_appearance_theme_entity" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "marketplaceId" character varying NOT NULL,
        "artifactId" character varying,
        "version" character varying,
        "name" character varying NOT NULL,
        "description" text,
        "tokens" text NOT NULL,
        "background" text,
        "ui" text,
        "editor" text,
        "preview" text,
        "publisherId" character varying,
        "price" integer NOT NULL DEFAULT 0,
        "currency" character varying NOT NULL DEFAULT 'USD',
        "status" character varying NOT NULL DEFAULT 'published',
        "tags" text NOT NULL DEFAULT '[]',
        "downloadCount" integer NOT NULL DEFAULT 0,
        "publishedAt" TIMESTAMPTZ,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_marketplace_appearance_theme_entity" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_marketplace_appearance_theme_entity_marketplaceId" UNIQUE ("marketplaceId")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "marketplace_appearance_icon_entity" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "marketplaceId" character varying NOT NULL,
        "artifactId" character varying,
        "version" character varying,
        "name" character varying NOT NULL,
        "description" text,
        "definition" text NOT NULL,
        "assets" text NOT NULL,
        "fallback" text,
        "publisherId" character varying,
        "price" integer NOT NULL DEFAULT 0,
        "currency" character varying NOT NULL DEFAULT 'USD',
        "status" character varying NOT NULL DEFAULT 'published',
        "tags" text NOT NULL DEFAULT '[]',
        "downloadCount" integer NOT NULL DEFAULT 0,
        "publishedAt" TIMESTAMPTZ,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_marketplace_appearance_icon_entity" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_marketplace_appearance_icon_entity_marketplaceId" UNIQUE ("marketplaceId")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "marketplace_appearance_icon_entity"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "marketplace_appearance_theme_entity"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "catalog_entitlement_entity"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "published_catalog_artifact_entity"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "skill_catalog_entry_entity"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "agency_catalog_entry_entity"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "api_project_invite"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "api_project_member"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "api_project"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "api_auth_session"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "marketplace_user_entity"`);
  }
}
