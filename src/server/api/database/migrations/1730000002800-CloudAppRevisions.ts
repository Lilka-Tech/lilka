import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CloudAppRevisions1730000002800 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE cloud_app (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL REFERENCES api_tenant(id) ON DELETE RESTRICT,
        "projectId" uuid NOT NULL REFERENCES api_project(id) ON DELETE RESTRICT,
        name varchar(100) NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        UNIQUE ("tenantId", id), UNIQUE ("tenantId", name)
      );
      CREATE TABLE cloud_app_module_version (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL REFERENCES api_tenant(id) ON DELETE RESTRICT,
        name varchar(100) NOT NULL,
        digest varchar(71) NOT NULL,
        manifest jsonb NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        UNIQUE ("tenantId", name, digest)
      );
      CREATE TABLE cloud_app_revision (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL,
        "appId" uuid NOT NULL,
        digest varchar(71) NOT NULL,
        manifest jsonb NOT NULL,
        "publishedBy" uuid NOT NULL REFERENCES marketplace_user_entity(id) ON DELETE RESTRICT,
        "publishedAt" timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY ("tenantId", "appId") REFERENCES cloud_app ("tenantId", id) ON DELETE RESTRICT,
        UNIQUE ("tenantId", "appId", digest),
        UNIQUE ("tenantId", "appId", id)
      );
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE cloud_app_revision; DROP TABLE cloud_app_module_version; DROP TABLE cloud_app');
  }
}
