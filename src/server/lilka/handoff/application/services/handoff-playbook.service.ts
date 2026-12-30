import { Inject, Injectable, Optional } from '@nestjs/common';
import { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import type { DotAgentsEmbeddingsClient } from '@/shared/dotagents-sdk';
import { type HandoffPlaybookInput, HandoffPlaybookStepSchema } from '@/shared/models/handoff.schema';
import type { HandoffModelResolverPort, HandoffPlaybookHint } from '../../domain/contracts/handoff-cognition.port';
import { BUILTIN_HANDOFF_PLAYBOOKS } from '../../domain/engine/handoff-builtin-playbooks';
import { type PlaybookMatchCandidate, rankPlaybooks, type ScoredPlaybook } from '../../domain/engine/handoff-playbook-matcher';
import type { HandoffPlaybookEntity } from '../../domain/entities/handoff-playbook.entity';
import { HandoffRepository } from '../../domain/repositories/handoff.repository';

const EMBEDDING_BOOST_MIN_PLAYBOOKS = 40;

export interface HandoffPlaybookView {
  readonly id: string;
  readonly bundleId: string;
  readonly appName: string;
  readonly intentTitle: string;
  readonly keywords: string[];
  readonly steps: HandoffPlaybookInput['steps'];
  readonly source: 'builtin' | 'learned' | 'user';
  readonly successCount: number;
  readonly lastUsedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

function safeParseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function safeParseSteps(raw: string): HandoffPlaybookInput['steps'] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => HandoffPlaybookStepSchema.safeParse(entry))
      .filter((res) => res.success)
      .map((res) => res.data);
  } catch {
    return [];
  }
}

function toPlaybookView(entity: HandoffPlaybookEntity): HandoffPlaybookView {
  return {
    id: entity.id,
    bundleId: entity.bundleId,
    appName: entity.appName,
    intentTitle: entity.intentTitle,
    keywords: safeParseStringArray(entity.keywordsJson),
    steps: safeParseSteps(entity.stepsJson),
    source: entity.source,
    successCount: entity.successCount,
    lastUsedAt: entity.lastUsedAt ?? null,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

function toCandidate(view: HandoffPlaybookView): PlaybookMatchCandidate {
  return {
    id: view.id,
    bundleId: view.bundleId,
    appName: view.appName,
    intentTitle: view.intentTitle,
    keywords: view.keywords,
    steps: view.steps,
    successCount: view.successCount,
  };
}

@Injectable()
export class HandoffPlaybookService {
  private seeded = false;
  private seedingPromise: Promise<void> | null = null;
  private readonly embeddingCache = new Map<string, number[]>();

  constructor(
    @Inject(HandoffRepository) private readonly repository: HandoffRepository,
    @Optional() @Inject(DotAgentsRuntimeContextFactory) private readonly modelResolver?: DotAgentsRuntimeContextFactory,
  ) {}

  async ensureBuiltinPlaybooksSeeded(): Promise<void> {
    if (this.seeded) return;
    if (!this.seedingPromise) {
      this.seedingPromise = this.seedInternal().finally(() => {
        this.seedingPromise = null;
      });
    }
    await this.seedingPromise;
  }

  async listPlaybooks(bundleId?: string): Promise<HandoffPlaybookView[]> {
    await this.ensureBuiltinPlaybooksSeeded();
    const entities = await this.repository.listPlaybooks(bundleId ? { bundleId } : undefined);
    return entities.map(toPlaybookView);
  }

  async upsertPlaybook(input: HandoffPlaybookInput): Promise<HandoffPlaybookView> {
    await this.ensureBuiltinPlaybooksSeeded();

    const payload = {
      bundleId: input.bundleId.trim(),
      appName: input.appName.trim(),
      intentTitle: input.intentTitle.trim(),
      keywordsJson: JSON.stringify(input.keywords),
      stepsJson: JSON.stringify(input.steps),
    };

    const existingId = input.id ?? (await this.repository.findPlaybookByBundleAndIntent(payload.bundleId, payload.intentTitle))?.id;
    if (existingId) {
      const updated = await this.repository.updatePlaybook(existingId, payload);
      if (updated) {
        this.embeddingCache.delete(updated.id);
        return toPlaybookView(updated);
      }
    }

    const created = await this.repository.savePlaybook({ ...payload, source: 'user', successCount: 0 });
    return toPlaybookView(created);
  }

  deletePlaybook(id: string): Promise<boolean> {
    this.embeddingCache.delete(id);
    return this.repository.deletePlaybook(id);
  }

  async recordPlaybookSuccess(id: string): Promise<void> {
    await this.repository.incrementPlaybookSuccess(id);
  }

  async findRelevantPlaybooks(
    query: string,
    options: {
      readonly bundleId?: string | null;
      readonly limit?: number;
      readonly embeddingsClient?: DotAgentsEmbeddingsClient | null;
      readonly signal?: AbortSignal;
    } = {},
  ): Promise<ScoredPlaybook[]> {
    await this.ensureBuiltinPlaybooksSeeded();

    const useEmbeddings = (await this.repository.countPlaybooks()) > EMBEDDING_BOOST_MIN_PLAYBOOKS;
    const candidates = await this.loadPlaybookCandidates(options.bundleId, useEmbeddings);
    if (candidates.length === 0) return [];

    const semantic = useEmbeddings ? await this.resolveSemanticVectors(query, candidates, options.embeddingsClient, options.signal) : null;
    return rankPlaybooks(candidates, query, this.buildRankOptions(options, useEmbeddings, semantic));
  }

  private buildRankOptions(
    options: { readonly bundleId?: string | null; readonly limit?: number },
    useEmbeddings: boolean,
    semantic: { queryVector: number[]; playbookVectors: Map<string, number[]> } | null,
  ) {
    return {
      bundleId: options.bundleId,
      limit: options.limit ?? 4,
      includeCrossApp: !options.bundleId || useEmbeddings,
      queryVector: semantic?.queryVector,
      playbookVectors: semantic?.playbookVectors,
    };
  }

  private async loadPlaybookCandidates(bundleId: string | null | undefined, useEmbeddings: boolean): Promise<PlaybookMatchCandidate[]> {
    const trimmedBundle = bundleId?.trim();
    const filter = trimmedBundle && !useEmbeddings ? { bundleId: trimmedBundle } : undefined;
    const rows = await this.repository.listPlaybooks(filter);
    return rows.map(toPlaybookView).map(toCandidate);
  }

  async findHintsForTurn(
    query: string,
    bundleId?: string | null,
    embeddingsClient?: DotAgentsEmbeddingsClient | null,
    signal?: AbortSignal,
  ): Promise<HandoffPlaybookHint[]> {
    const scored = await this.findRelevantPlaybooks(query, { bundleId, limit: 3, embeddingsClient, signal });
    return scored
      .filter((entry) => entry.score >= 0.25)
      .map((entry) => ({
        id: entry.playbook.id,
        bundleId: entry.playbook.bundleId,
        appName: entry.playbook.appName,
        intentTitle: entry.playbook.intentTitle,
        steps: entry.playbook.steps,
      }));
  }

  private async resolveSemanticVectors(
    query: string,
    candidates: readonly PlaybookMatchCandidate[],
    providedClient?: DotAgentsEmbeddingsClient | null,
    signal?: AbortSignal,
  ): Promise<{ queryVector: number[]; playbookVectors: Map<string, number[]> } | null> {
    const embeddings = providedClient ?? (await this.resolveOptionalEmbeddings(signal));
    return embeddings ? this.computeEmbeddingsForCandidates(embeddings, query, candidates, signal) : null;
  }

  private async seedInternal(): Promise<void> {
    for (const seed of BUILTIN_HANDOFF_PLAYBOOKS) {
      const existing = await this.repository.findPlaybookByBundleAndIntent(seed.bundleId, seed.intentTitle);
      if (existing) continue;
      await this.repository.savePlaybook({
        bundleId: seed.bundleId,
        appName: seed.appName,
        intentTitle: seed.intentTitle,
        keywordsJson: JSON.stringify(seed.keywords),
        stepsJson: JSON.stringify(seed.steps),
        source: 'builtin',
        successCount: 0,
      });
    }
    this.seeded = true;
  }

  private resolveOptionalEmbeddings(signal?: AbortSignal): Promise<DotAgentsEmbeddingsClient | null> {
    const resolver = this.modelResolver as unknown as HandoffModelResolverPort | undefined;
    if (!resolver?.resolveGlobalEmbeddingsClient) return Promise.resolve(null);
    return resolver.resolveGlobalEmbeddingsClient(signal).catch(() => null);
  }

  private async computeEmbeddingsForCandidates(
    embeddings: DotAgentsEmbeddingsClient,
    query: string,
    candidates: readonly PlaybookMatchCandidate[],
    signal?: AbortSignal,
  ): Promise<{ queryVector: number[]; playbookVectors: Map<string, number[]> } | null> {
    try {
      const missing = candidates.filter((c) => !this.embeddingCache.has(c.id));
      const [queryResult, docsResult] = await Promise.all([
        embeddings.embed([query], { signal, mode: 'query' }),
        missing.length > 0
          ? embeddings.embed(
              missing.map((c) => `${c.appName} ${c.intentTitle} ${c.keywords.join(' ')}`),
              { signal, mode: 'passage' },
            )
          : Promise.resolve({ vectors: [], model: embeddings.model, dimension: 0 }),
      ]);
      const queryVector = queryResult.vectors[0];
      if (!queryVector || queryVector.length === 0) return null;

      missing.forEach((candidate, idx) => {
        const vec = docsResult.vectors[idx];
        if (vec && vec.length > 0) this.embeddingCache.set(candidate.id, vec);
      });

      const playbookVectors = new Map<string, number[]>();
      for (const candidate of candidates) {
        const cached = this.embeddingCache.get(candidate.id);
        if (cached) playbookVectors.set(candidate.id, cached);
      }
      return { queryVector, playbookVectors };
    } catch {
      return null;
    }
  }
}
