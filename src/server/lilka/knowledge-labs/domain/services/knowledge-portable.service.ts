import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { PortableHistorySanitizer } from '@/server/lilka/harness/history/portable-history-sanitizer.service';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { DOTAGENTS_LAYOUT, migrateDotAgentsPluralDirs } from '@/server/shared/dotagents';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { redactProjectSnapshotValue } from '@/server/shared/helpers/project-snapshot-security.helper';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabEntity } from '../entities/knowledge-lab.entity';
import { KnowledgeSourceEntity } from '../entities/knowledge-source.entity';
import { KnowledgeLabRepository } from '../repositories/knowledge-lab.repository';
import { ProcessKnowledgeSourceUseCase } from '../use-cases/process-knowledge-source.use-case';
import { RemoveKnowledgeSourceUseCase } from '../use-cases/remove-knowledge-source.use-case';

const common = {
  schemaVersion: z.literal(1),
  ref: z.string().uuid(),
  deleted: z.boolean().default(false),
};
const labSchema = z
  .object({
    ...common,
    kind: z.literal('lab'),
    name: z.string().min(1).max(500),
    description: z.string().nullable(),
    tags: z.array(z.string()),
    status: z.enum(['active', 'archived']),
  })
  .strict();
const sourceSchema = z
  .object({
    ...common,
    kind: z.literal('source'),
    labRef: z.string().uuid(),
    name: z.string().min(1).max(500),
    sourceType: z.enum([KnowledgeSourceType.TEXT, KnowledgeSourceType.CODE]),
    content: z.string().max(5_000_000),
    mimeType: z.string().nullable(),
    metadata: z.record(z.string(), z.unknown()).nullable(),
    indexed: z.boolean(),
    disabled: z.boolean(),
  })
  .strict();
const documentSchema = z.discriminatedUnion('kind', [labSchema, sourceSchema]);
type Document = z.infer<typeof documentSchema>;
const stateSchema = z.object({
  schemaVersion: z.literal(1),
  records: z.record(z.string(), z.object({ localId: z.string().uuid(), base: documentSchema.nullable() })),
});
type State = z.infer<typeof stateSchema>;
const keyOf = (document: Pick<Document, 'kind' | 'ref'>) => `${document.kind}:${document.ref}`;
const digest = (document: Document | undefined | null): string | null =>
  document ? createHash('sha256').update(JSON.stringify(document)).digest('hex') : null;

const KNOWLEDGE_PORTABLE_FILE_PATTERN = new RegExp(`^${DOTAGENTS_LAYOUT.knowledgeDir}/(lab|source)-[a-f0-9-]+\\.json$`);

/** Called under the portable root's inter-process lock. Databases and indexes remain private. */
@Injectable()
export class KnowledgePortableService implements OnModuleInit {
  private readonly filesystem = new PortableFilesystem();
  private readonly metadataSafety = new PortableHistorySanitizer();
  constructor(
    @InjectDataSource() private readonly database: DataSource,
    @Inject(KnowledgeLabRepository) private readonly labs: KnowledgeLabRepository,
    @Inject(ProcessKnowledgeSourceUseCase) private readonly processing: ProcessKnowledgeSourceUseCase,
    @Inject(RemoveKnowledgeSourceUseCase) private readonly removal: RemoveKnowledgeSourceUseCase,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.migrateUploadUris().catch(() => undefined);
  }

  private async migrateUploadUris(): Promise<void> {
    if (!this.database?.isInitialized) return;
    const hasLegacy = await this.database
      .query(
        "SELECT 1 FROM knowledge_source_entity WHERE instr(uri, '/.agents/knowledge/uploads/') > 0 OR instr(uri, '\\.agents\\knowledge\\uploads\\') > 0 LIMIT 1",
      )
      .catch(() => [] as unknown[]);
    if (!hasLegacy.length) return;
    await runSerializedTransaction(this.database, async (manager) => {
      await manager.query(
        "UPDATE knowledge_source_entity SET uri = replace(replace(uri, '/.agents/knowledge/uploads/', '/.agents/knowledges/uploads/'), '\\.agents\\knowledge\\uploads\\', '\\.agents\\knowledges\\uploads\\') WHERE instr(uri, '/.agents/knowledge/uploads/') > 0 OR instr(uri, '\\.agents\\knowledge\\uploads\\') > 0",
      );
    });
  }

  sync(projectId: string, portableRoot: string): Promise<void> {
    return serializeDataSourceWrite(this.database, () => {
      // Never wait for an existing ingestion while owning its next SQLite write slot.
      // The projection refresh retries after ingestion releases its normal API operation.
      if (this.processing.hasActiveProcessing()) throw new Error('Knowledge ingestion is active; sharing will retry after it completes');
      return this.reconcile(projectId, portableRoot);
    });
  }

  async getPortableLabRefs(projectId: string, localLabIds: string[]): Promise<string[]> {
    const state = await this.readState(projectId);
    const refs: string[] = [];
    for (const localId of [...new Set(localLabIds)]) {
      const lab = await this.database.getRepository(KnowledgeLabEntity).findOneBy({
        id: localId as UUID,
        projectId: projectId as UUID,
        isDefault: false,
      });
      // Bindings to the private default lab remain local; they must never publish personal chronicles.
      if (!lab) continue;
      const record = Object.entries(state.records).find(
        ([key, value]) => key.startsWith('lab:') && value.localId === localId && value.base && !value.base.deleted,
      );
      if (!record) throw new Error(`Knowledge lab must synchronize before its binding can be shared: ${localId}`);
      refs.push(record[0].slice('lab:'.length));
    }
    return refs;
  }

  async resolvePortableLabRefs(projectId: string, refs: string[]): Promise<string[]> {
    const state = await this.readState(projectId);
    const ids: string[] = [];
    for (const ref of [...new Set(refs)]) {
      const record = state.records[`lab:${ref}`];
      if (!record?.base || record.base.deleted) throw new Error(`Agent references an unavailable shared Knowledge lab: ${ref}`);
      const lab = await this.database.getRepository(KnowledgeLabEntity).findOneBy({
        id: record.localId as UUID,
        projectId: projectId as UUID,
        isDefault: false,
      });
      if (!lab) throw new Error(`Agent references a Knowledge lab outside the project: ${ref}`);
      ids.push(lab.id);
    }
    return ids;
  }

  private async readState(projectId: string): Promise<State> {
    return this.filesystem.readText(join(resolveLilkaDataDirectory(), 'knowledge-sharing'), `${projectId}.json`).then(
      (text) => stateSchema.parse(JSON.parse(text)),
      (error: NodeJS.ErrnoException): State => {
        if (error.code === 'ENOENT') return { schemaVersion: 1, records: {} };
        throw error;
      },
    );
  }

  private async reconcile(projectId: string, portableRoot: string): Promise<void> {
    await migrateDotAgentsPluralDirs(portableRoot);
    await this.migrateUploadUris();
    const privateRoot = join(resolveLilkaDataDirectory(), 'knowledge-sharing');
    const statePath = `${projectId}.json`;
    await this.filesystem.ensureRoot(privateRoot);
    const state = await this.readState(projectId);
    const local = await this.localDocuments(projectId as UUID, state);
    const remote = new Map<string, Document>();
    const paths = await this.filesystem.list(portableRoot, DOTAGENTS_LAYOUT.knowledgeDir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const path of paths.filter((value) => KNOWLEDGE_PORTABLE_FILE_PATTERN.test(value))) {
      const document = documentSchema.parse(JSON.parse(await this.filesystem.readText(portableRoot, path)));
      if (path !== this.path(document)) throw new Error(`Knowledge document identity does not match its path: ${path}`);
      remote.set(keyOf(document), document);
    }
    const changes: Array<{
      direction: 'import' | 'export';
      document: Document;
    }> = [];
    const keys = [...new Set([...local.keys(), ...remote.keys(), ...Object.keys(state.records)])].sort();
    for (const key of keys) {
      const base = state.records[key]?.base;
      const current = local.get(key) ?? (base ? { ...base, deleted: true } : undefined);
      // An externally removed known document is a deletion, not permission to resurrect it.
      const incoming = remote.get(key) ?? (base ? { ...base, deleted: true } : undefined);
      if (digest(current) === digest(incoming)) {
        if (current && state.records[key]) state.records[key].base = current;
        continue;
      }
      const localChanged = digest(current) !== digest(base);
      const remoteChanged = digest(incoming) !== digest(base);
      if (localChanged && remoteChanged) throw new Error(`Knowledge sharing conflict requires review: ${key}`);
      const document = remoteChanged ? incoming : current;
      if (!document) continue;
      changes.push({
        direction: remoteChanged ? 'import' : 'export',
        document,
      });
      state.records[key] ??= { localId: randomUUID(), base: null };
    }
    // Persist mappings before importing so an interruption cannot create duplicate local identities.
    await this.filesystem.writeTextAtomic(privateRoot, statePath, JSON.stringify(state));
    for (const change of changes.sort((a, b) => Number(a.document.kind === 'source') - Number(b.document.kind === 'source'))) {
      const key = keyOf(change.document);
      if (change.direction === 'import') await runSerializedTransaction(this.database, () => this.apply(projectId as UUID, change.document, state));
      await this.filesystem.writeTextAtomic(portableRoot, this.path(change.document), `${JSON.stringify(change.document, null, 2)}\n`);
      state.records[key].base = change.document;
      await this.filesystem.writeTextAtomic(privateRoot, statePath, JSON.stringify(state));
    }
  }

  private path(document: Pick<Document, 'kind' | 'ref'>): string {
    return `${DOTAGENTS_LAYOUT.knowledgeDir}/${document.kind}-${document.ref}.json`;
  }

  private async localDocuments(projectId: UUID, state: State): Promise<Map<string, Document>> {
    const output = new Map<string, Document>();
    const reference = (kind: Document['kind'], localId: string): string => {
      const existing = Object.entries(state.records).find(([key, record]) => key.startsWith(`${kind}:`) && record.localId === localId);
      const ref = existing ? existing[0].slice(kind.length + 1) : localId;
      state.records[`${kind}:${ref}`] ??= { localId, base: null };
      return ref;
    };
    const labs = await this.database.getRepository(KnowledgeLabEntity).find({ where: { projectId, isDefault: false }, relations: ['sources'] });
    for (const lab of labs) {
      const ref = reference('lab', lab.id);
      const document = labSchema.parse(
        redactProjectSnapshotValue({
          schemaVersion: 1,
          kind: 'lab',
          ref,
          deleted: false,
          name: lab.name,
          description: lab.description ?? null,
          tags: lab.tags,
          status: lab.status,
        }),
      );
      output.set(keyOf(document), document);
      for (const source of lab.sources) {
        if (![KnowledgeSourceType.TEXT, KnowledgeSourceType.CODE].includes(source.sourceType) || source.metadata?.derived === true) continue;
        const sourceDocument = sourceSchema.parse(
          redactProjectSnapshotValue({
            schemaVersion: 1,
            kind: 'source',
            ref: reference('source', source.id),
            labRef: ref,
            deleted: Boolean(state.records[`source:${reference('source', source.id)}`]?.base?.deleted && source.status === KnowledgeSourceStatus.DISABLED),
            name: source.name,
            sourceType: source.sourceType,
            content: source.content ?? '',
            mimeType: source.mimeType ?? null,
            metadata: this.metadataSafety.sanitize(source.metadata ?? null),
            indexed: Boolean(source.publishedVersionId),
            disabled: source.status === KnowledgeSourceStatus.DISABLED,
          }),
        );
        output.set(keyOf(sourceDocument), sourceDocument);
      }
    }
    return output;
  }

  private async apply(projectId: UUID, document: Document, state: State): Promise<void> {
    const id = state.records[keyOf(document)].localId as UUID;
    if (document.kind === 'lab') {
      const existing = await this.database.getRepository(KnowledgeLabEntity).findOneBy({ id });
      if (existing && existing.projectId !== projectId) throw new Error('Knowledge lab mapping crosses the project boundary');
      if (document.deleted) {
        if (existing) await this.labs.delete(id);
        return;
      }
      const { name, description, status, tags } = document;
      if (existing) await this.labs.update(id, { name, description, status, tags });
      else
        await this.labs.create({
          id,
          projectId,
          name,
          description,
          status,
          tags,
          isDefault: false,
          autoIngestConversations: false,
        });
      return;
    }
    const labId = state.records[`lab:${document.labRef}`]?.localId as UUID | undefined;
    if (!labId) throw new Error(`Knowledge source references an unknown lab: ${document.labRef}`);
    const repository = this.database.getRepository(KnowledgeSourceEntity);
    const existing = await repository.findOneBy({ id });
    if (existing && existing.labId !== labId) throw new Error('Knowledge source mapping crosses the lab boundary');
    if (document.deleted) {
      if (existing) await this.removal.execute(id);
      return;
    }
    await this.labs.findById(labId);
    const { name, sourceType, content, mimeType, metadata } = document;
    await repository.save({
      id,
      labId,
      name,
      sourceType,
      content,
      mimeType,
      metadata,
      status: document.disabled ? KnowledgeSourceStatus.DISABLED : existing?.publishedVersionId ? KnowledgeSourceStatus.STALE : KnowledgeSourceStatus.PENDING,
      syncEnabled: false,
    });
    if (document.disabled) {
      await this.removal.execute(id);
      return;
    }
    if (document.indexed) {
      await this.processing.execute(id);
      const processed = await repository.findOneByOrFail({ id });
      if (processed.status !== KnowledgeSourceStatus.READY || processed.contentHash !== createHash('sha256').update(content).digest('hex'))
        throw new Error(`Imported Knowledge source failed local indexing: ${document.ref}`);
    }
  }
}
