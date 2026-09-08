import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class MarketplaceInstallationMigrationSeed implements OnModuleInit {
  constructor(@Inject(DataSource) private readonly dataSource: DataSource) {}

  async onModuleInit() {
    await this.dataSource.query(
      `CREATE TABLE IF NOT EXISTS marketplace_installation (id varchar PRIMARY KEY NOT NULL, catalog varchar NOT NULL, artifactType varchar NOT NULL, catalogId varchar NOT NULL, version varchar NOT NULL, digest varchar NOT NULL, projectScope varchar NOT NULL DEFAULT 'personal', target text, createdAt datetime NOT NULL DEFAULT (datetime('now')), updatedAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(catalog, artifactType, catalogId, projectScope))`,
    );
  }
}
