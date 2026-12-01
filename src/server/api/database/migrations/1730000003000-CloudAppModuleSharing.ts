import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CloudAppModuleSharing1730000003000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE cloud_app_module_grant (
      "versionId" uuid NOT NULL REFERENCES cloud_app_module_version(id) ON DELETE CASCADE,
      "tenantId" uuid NOT NULL REFERENCES api_tenant(id) ON DELETE CASCADE,
      PRIMARY KEY ("versionId","tenantId")
    )`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE cloud_app_module_grant');
  }
}
