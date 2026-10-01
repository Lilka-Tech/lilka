import type { ActionCandidate, ActionObservation, ActionProviderId } from '@/server/shared/types/action-surface';
import type { DomainToolSet } from '@/server/shared/types/message-generation.type';
export type ProviderContext = {
  tools: DomainToolSet;
  objective: string;
  system: 'system1' | 'system2';
  canGenerate?: boolean;
  maxActions: number;
  signal?: AbortSignal;
};
export interface ActionProvider {
  readonly id: ActionProviderId;
  isAvailable?(context: ProviderContext): boolean;
  observe(context: ProviderContext): Promise<ActionObservation>;
  discover(context: ProviderContext): Promise<ActionCandidate[]>;
  /** Read-only revalidation for candidates backed by an existing authorized tool executor. */
  validate?(action: ActionCandidate, args: Record<string, unknown>, context: ProviderContext): Promise<void>;
  acceptResult?(action: ActionCandidate, args: Record<string, unknown>, result: unknown): void;
  /** Executes native provider actions exactly once; toolName bindings use the authorized tool executor. */
  execute(action: ActionCandidate, args: Record<string, unknown>, context: ProviderContext): Promise<unknown>;
}
export const readPolicy = {
  risk: 'low',
  requiresApproval: false,
  reversible: true,
  allowed: true,
} as const;

/** Native discovery retains provider state while respecting its underlying executor policy. */
export function nativeDiscoveryPolicy(context: ProviderContext, ...executors: string[]): ActionCandidate['policy'] {
  const tools = executors.map((name) => context.tools[name]);
  const tool = tools.find((candidate) => !!candidate?.execute) ?? tools.find(Boolean);
  return { ...readPolicy, ...tool?.actionPolicy };
}
export function assertNativeDiscoveryAllowed(context: ProviderContext, ...executors: string[]): void {
  const policy = nativeDiscoveryPolicy(context, ...executors);
  if (!policy.allowed || policy.requiresApproval) throw new Error('ACTION_POLICY_CHANGED');
}

export function canGenerateFields(context: ProviderContext): boolean {
  return context.canGenerate ?? context.system === 'system2';
}
