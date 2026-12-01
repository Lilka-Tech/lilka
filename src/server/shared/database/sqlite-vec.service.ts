import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import * as sqliteVec from 'sqlite-vec';
import { DataSource } from 'typeorm';

/**
 * Loads the native `sqlite-vec` extension into the TypeORM SQLite connection so Knowledge Labs can
 * run native KNN vector search (`vec0` virtual tables) instead of an in-JS brute-force scan.
 *
 * The extension is REQUIRED: if it cannot be loaded (missing native binary, or a `sqlite3` build
 * without loadable-extension support), startup fails loudly rather than silently degrading. This is
 * an explicit product decision — vector retrieval assertiveness depends on the extension.
 *
 * Loading is idempotent and cached; `ensureLoaded()` can be called defensively by vector services.
 */
@Injectable()
export class SqliteVecExtensionService implements OnApplicationBootstrap {
  private loaded = false;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(SqliteVecExtensionService.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.ensureLoaded();
  }

  /** Loads sqlite-vec once into the active connection. Throws if the extension cannot be loaded. */
  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    if (this.dataSource.options.type !== 'sqlite') {
      // Only the local SQLite runtime uses sqlite-vec; other drivers are out of scope here.
      this.loaded = true;
      return;
    }
    const connection = (
      this.dataSource.driver as {
        databaseConnection?: { loadExtension(file: string, callback: (error: Error | null) => void): void };
      }
    ).databaseConnection;
    if (!connection) throw new Error('sqlite-vec: SQLite connection is not available; cannot load the vector extension.');
    try {
      // node-sqlite3 queues `loadExtension`; the callback is the only proof that
      // the native extension is loaded before the first vec_* query runs.
      await new Promise<void>((resolve, reject) => {
        connection.loadExtension(sqliteVec.getLoadablePath(), (error) => (error ? reject(error) : resolve()));
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `sqlite-vec: failed to load the native vector extension. Knowledge Labs vector search requires it. ` +
          `Ensure the sqlite-vec native binary for this platform is packaged and that sqlite3 supports loadable extensions. Cause: ${message}`,
      );
    }
    const rows = (await this.dataSource.query('SELECT vec_version() AS version')) as Array<{ version: string }>;
    const version = rows[0]?.version;
    if (!version) throw new Error('sqlite-vec: loaded the extension but vec_version() returned no value.');
    this.loaded = true;
    this.logger.info(`sqlite-vec extension loaded (${version})`);
  }

  isLoaded(): boolean {
    return this.loaded;
  }
}
