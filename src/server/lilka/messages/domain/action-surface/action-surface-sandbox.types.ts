import type { ActionCandidate, ActionObservation } from '@/server/shared/types/action-surface';
import type { DeclarativeManifest } from '@/server/lilka/plugins/domain/action-surface/declarative-action-surface-manifest.schema';
import type { ToolInvokeProxy } from './action-surface-tool-invoke.proxy';

export type SandboxActionSurfaceContext = {
  providerId: string;
  manifest: Pick<DeclarativeManifest, 'id' | 'displayName' | 'description'>;
  objective: string;
  system: 'system1' | 'system2';
  maxActions: number;
  tools: ToolInvokeProxy;
  signal?: AbortSignal;
};

export type ActionSurfaceSandboxHandlerModule = {
  observe(context: SandboxActionSurfaceContext): Promise<ActionObservation | { summary: string }>;
  discover(context: SandboxActionSurfaceContext): Promise<ActionCandidate[]>;
  execute(context: SandboxActionSurfaceContext, action: ActionCandidate, args: Record<string, unknown>): Promise<unknown>;
  acceptResult?(
    context: SandboxActionSurfaceContext,
    action: ActionCandidate,
    args: Record<string, unknown>,
    result: unknown,
  ): void | Promise<void>;
};
