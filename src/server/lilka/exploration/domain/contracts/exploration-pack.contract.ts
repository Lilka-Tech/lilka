import type {
  ExplorationBudget,
  ExplorationCitation,
  ExplorationDomain,
  ExplorationEntityKind,
  ExplorationFinding,
} from '@/server/shared/types/decision-exploration';
import type { EntityPool } from '../services/entity-pool.service';

export type ExplorationToolRole = 'catalog' | 'probe' | 'inspect' | 'triage';

export interface ExplorationOptionItem {
  /** Human-readable description shown to JEV (must clearly distinguish candidates). */
  readonly label: string;
  /** Concrete typed runtime value passed to the tool when selected. */
  readonly value: unknown;
  /** Optional stable deduplication key (defaults to JSON.stringify(value)). */
  readonly key?: string;
  /** Pinned items are preserved in every shard during >255 tournament sharding. */
  readonly pinned?: boolean;
}

export type ParameterOptionSource =
  | {
      readonly kind: 'static_enum';
      readonly options: readonly ExplorationOptionItem[];
    }
  | {
      readonly kind: 'catalog';
      readonly catalogKey: string;
      readonly fallbackOptions?: readonly ExplorationOptionItem[];
    }
  | {
      readonly kind: 'entity_pool';
      readonly entityKinds: readonly ExplorationEntityKind[];
      readonly includeCatalogKeys?: readonly string[];
      readonly maxOptions?: number;
    }
  | {
      readonly kind: 'discrete_buckets';
      readonly buckets: ReadonlyArray<{ readonly label: string; readonly value: number }>;
    }
  | {
      readonly kind: 'boolean_noul';
      readonly trueLabel: string;
      readonly falseLabel: string;
      readonly threshold?: number;
      readonly defaultValue?: boolean;
    }
  | {
      /** Deterministically constructs an argument string (e.g., Datadog query) from sibling chosen facets. */
      readonly kind: 'composed_query';
      readonly build: (selectedArgs: Record<string, unknown>, ctx: ExplorationRuntimeContext) => string;
    };

export interface ExplorationParameterBeamConfig {
  readonly maxFanOut: number;
  readonly minProbability: number;
}

export interface ExplorationParameterSpec {
  readonly name: string;
  readonly prompt: string;
  readonly required: boolean;
  readonly source: ParameterOptionSource;
  readonly beam?: ExplorationParameterBeamConfig;
  readonly allowSkipOption?: { readonly description: string };
}

export interface ExplorationToolExecutionOutput {
  readonly summary: string;
  readonly excerpt: string;
  readonly raw?: unknown;
  readonly citations?: readonly ExplorationCitation[];
  readonly harvestedEntities?: Partial<Record<ExplorationEntityKind, readonly string[]>>;
  readonly catalogUpdates?: Record<string, readonly ExplorationOptionItem[]>;
  readonly findings?: readonly ExplorationFinding[];
}

export interface ExplorationRuntimeContext {
  readonly objective: string;
  readonly workspaceRoot: string | null;
  readonly projectId: string | null;
  readonly permittedMcpNames: readonly string[];
  readonly signal?: AbortSignal;
  readonly entityPool: EntityPool;
  readonly catalogs: Map<string, ExplorationOptionItem[]>;
  readonly budget: ExplorationBudget;
  readonly beamWidth: number;
}

export interface ExplorationToolDefinition {
  readonly id: string;
  readonly pack: string;
  readonly domain: ExplorationDomain;
  readonly role: ExplorationToolRole;
  /** Every exploration tool MUST declare readOnly: true; the engine rejects anything else. */
  readonly readOnly: true;
  readonly description: string;
  readonly parameters: readonly ExplorationParameterSpec[];
  /** Optional readiness gate beyond required parameter option availability. */
  readonly isRunnable?: (ctx: ExplorationRuntimeContext) => boolean;
  /** Optional triage hook: marks tools that evaluate existing evidence via decision questions directly. */
  readonly triageEvidence?: boolean;
  /**
   * Optional runtime-side argument normalizer & canonical orderer.
   * Ensures downstream local/MCP runners always receive arguments in canonical order and shape,
   * and returns a semantic key for deduplicating equivalent calls.
   */
  readonly canonicalizeArgs?: (
    args: Record<string, unknown>,
    ctx: ExplorationRuntimeContext,
  ) => { readonly args: Record<string, unknown>; readonly semanticKey: string };
  execute(args: Record<string, unknown>, ctx: ExplorationRuntimeContext): Promise<ExplorationToolExecutionOutput>;
}

export interface ExplorationPack {
  readonly id: string;
  readonly domain: ExplorationDomain;
  readonly description: string;
  isAvailable(ctx: ExplorationRuntimeContext): boolean;
  bootstrapCatalogs?(ctx: ExplorationRuntimeContext): Promise<{
    readonly catalogs?: Record<string, readonly ExplorationOptionItem[]>;
    readonly entities?: Partial<Record<ExplorationEntityKind, readonly string[]>>;
    readonly summary?: string;
  }>;
  getTools(ctx: ExplorationRuntimeContext): readonly ExplorationToolDefinition[];
}
