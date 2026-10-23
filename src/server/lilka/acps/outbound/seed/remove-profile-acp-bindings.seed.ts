import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

/** Remove obsolete profile routing preferences; concrete ACP connections remain intact. */
@Injectable()
export class RemoveProfileAcpBindingsSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.db.query('DROP TABLE IF EXISTS acp_registry_binding');
    await this.db.query('DROP TABLE IF EXISTS acp_registry_requirement');
    await this.db.query('DROP TABLE IF EXISTS acp_registry_binding_migration');
  }
}
