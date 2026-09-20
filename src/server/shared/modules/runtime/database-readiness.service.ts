import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

/**
 * Service-layer wrapper around database readiness checks so health controllers never inject the ORM
 * directly (satisfies nestjs-doctor's no-orm-in-controllers rule). Keeps the ORM dependency in the
 * service layer where it belongs.
 */
@Injectable()
export class DatabaseReadinessService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** True when the connection is initialized. Cheap, synchronous. */
  isInitialized(): boolean {
    return this.dataSource.isInitialized;
  }

  /** Verifies the connection can serve a trivial query. Returns false when uninitialized or failing. */
  async isReady(): Promise<boolean> {
    if (!this.dataSource.isInitialized) return false;
    try {
      await this.dataSource.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}
