export type RetrievalKind = 'user-memory' | 'project-memory' | 'knowledge' | 'file' | 'vector';

export interface RetrievalRequest {
  kind: RetrievalKind;
  query: string;
  limit: number;
  userId: string;
  projectId?: string;
  sourceId?: string;
}

export interface RetrievalItem {
  id: string;
  source: { kind: RetrievalKind; scope: 'user' | 'project'; ownerId: string; sourceId?: string };
  contentRef: string;
  score?: number;
}

export interface RetrievalTrace {
  kind: RetrievalKind;
  scope: 'user' | 'project';
  ownerId: string;
  sourceId?: string;
  resultCount: number;
  limit: number;
}

export interface RetrievalPort {
  retrieve(input: RetrievalRequest & { ownerId: string }): Promise<Array<Omit<RetrievalItem, 'source'>>>;
}

export interface RetrievalAuthority {
  assertAllowed(input: RetrievalRequest & { ownerId: string }): void | Promise<void>;
}

export class ScopedRetrievalActions {
  constructor(
    private readonly ports: Partial<Record<RetrievalKind, RetrievalPort>>,
    private readonly authority: RetrievalAuthority,
  ) {}

  async execute(input: RetrievalRequest): Promise<{ items: RetrievalItem[]; trace: RetrievalTrace }> {
    const scope = input.kind === 'user-memory' ? 'user' : 'project';
    const ownerId = scope === 'user' ? input.userId : input.projectId;
    if (!ownerId) throw new Error('HOOK_RETRIEVAL_SCOPE_REQUIRED');
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100) throw new Error('HOOK_RETRIEVAL_LIMIT_INVALID');
    const scopedInput = { ...input, ownerId };
    await this.authority.assertAllowed(scopedInput);
    const port = this.ports[input.kind];
    if (!port) throw new Error('HOOK_RETRIEVAL_SOURCE_UNAVAILABLE');
    const results = (await port.retrieve(scopedInput)).slice(0, input.limit);
    const source = { kind: input.kind, scope, ownerId, ...(input.sourceId ? { sourceId: input.sourceId } : {}) } as const;
    return {
      items: results.map((result) => ({ ...result, source })),
      trace: { ...source, resultCount: results.length, limit: input.limit },
    };
  }
}
