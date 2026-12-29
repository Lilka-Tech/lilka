import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { MiddlewareOptions, MiddlewareResponse, TRPCMiddleware } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const PROJECT_READ_ROUTERS = new Set(['agentRouter', 'lineRouter', 'stationRouter', 'conversationRouter', 'projectRouter']);
const PROJECT_READ_PATHS = new Set([
  'skillRouter.querySkills',
  'skillRouter.querySkillById',
  'skillRouter.querySkillUsages',
  'skillRouter.querySkillFiles',
  'knowledgeLabsRouter.queryLabs',
  'knowledgeLabsRouter.queryLabById',
  'knowledgeLabsRouter.querySources',
  'knowledgeLabsRouter.querySourceVersions',
  'knowledgeLabsRouter.queryIngestionJobs',
  'knowledgeLabsRouter.searchKnowledge',
  'knowledgeLabsRouter.queryNotes',
  'knowledgeLabsRouter.queryArtifacts',
  'knowledgeLabsRouter.queryKnowledgeGraph',
  'knowledgeLabsRouter.getProjectIndexStatus',
  'knowledgeLabsRouter.searchProjectIndex',
]);

/** The desktop uses one SQLite connection: an unrelated reader can otherwise see an in-progress transaction. */
@Injectable()
export class SqliteQueryIsolationMiddleware implements TRPCMiddleware {
  constructor(@InjectDataSource() private readonly database: DataSource) {}

  use(options: MiddlewareOptions): MiddlewareResponse {
    // Mutations can include remote inference and retain their own short repository transactions.
    // Provider model discovery and catalog search perform network work in query handlers.
    // Hold the connection slot only for local project projection reads, never for those remote operations.
    if (options.type !== 'query' || (!PROJECT_READ_ROUTERS.has(options.path.split('.')[0]!) && !PROJECT_READ_PATHS.has(options.path))) return options.next();
    return serializeDataSourceWrite(this.database, () => options.next());
  }
}
