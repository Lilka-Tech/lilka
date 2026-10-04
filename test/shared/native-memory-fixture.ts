import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { NativeMemoryMigrationService } from '@/server/lilka/memories/domain/services/native-memory-migration.service';
import { NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

export async function nativeMemoryFixture(database: string) {
  const db = await new DataSource({ type: 'sqlite', database, entities: [] }).initialize();
  const store = new NativeMemoryStoreService(db);
  const projection = new NativeMemoryProjectionService(store);
  const migration = new NativeMemoryMigrationService(store, projection);
  const gateway = new ScopedMemoryMcpGateway(store, projection, new MemoryMcpToolPolicyService(), migration);
  return { db, store, projection, migration, gateway };
}
