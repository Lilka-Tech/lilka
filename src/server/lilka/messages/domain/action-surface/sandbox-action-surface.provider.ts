import type { ActionSurfaceExtensionBinding } from '@/server/lilka/plugins/domain/action-surface/action-surface-extension.types';
import { extensionProviderId } from '@/server/lilka/plugins/domain/action-surface/declarative-action-surface-manifest.schema';
import type { ActionCandidate, ActionObservation } from '@/server/shared/types/action-surface';
import type { ActionProvider, ProviderContext } from './action-provider';
import type { ActionSurfaceSandboxHandlerModule, SandboxActionSurfaceContext } from './action-surface-sandbox.types';
import { loadActionSurfaceSandboxHandler } from './action-surface-sandbox-handler.loader';
import { createToolInvokeProxy } from './action-surface-tool-invoke.proxy';

export class SandboxActionSurfaceProvider implements ActionProvider {
  readonly id: string;
  private handlerPromise?: Promise<ActionSurfaceSandboxHandlerModule>;
  private lastContext?: ProviderContext;

  constructor(
    private readonly binding: ActionSurfaceExtensionBinding,
    private readonly injectedHandler?: ActionSurfaceSandboxHandlerModule,
  ) {
    this.id = extensionProviderId(binding.manifest.id);
  }

  isAvailable(context: ProviderContext): boolean {
    const requiredTools = this.binding.manifest.requires?.tools ?? [];
    if (requiredTools.length && !requiredTools.every((name) => !!context.tools[name])) return false;
    return true;
  }

  private async handler(): Promise<ActionSurfaceSandboxHandlerModule> {
    if (this.injectedHandler) return this.injectedHandler;
    if (!this.handlerPromise) this.handlerPromise = loadActionSurfaceSandboxHandler(this.binding);
    return this.handlerPromise;
  }

  private rememberContext(context: ProviderContext): void {
    this.lastContext = context;
  }

  private sandboxContext(context: ProviderContext): SandboxActionSurfaceContext {
    const allowedTools = this.binding.manifest.requires?.tools ?? [];
    return {
      providerId: this.id,
      manifest: {
        id: this.binding.manifest.id,
        displayName: this.binding.manifest.displayName,
        description: this.binding.manifest.description,
      },
      objective: context.objective,
      system: context.system,
      maxActions: context.maxActions,
      tools: createToolInvokeProxy(context.tools, allowedTools),
      signal: context.signal,
    };
  }

  private normalizeObservation(value: ActionObservation | { summary: string }): ActionObservation {
    if ('providerId' in value) return value;
    return { providerId: this.id, summary: value.summary };
  }

  async observe(context: ProviderContext): Promise<ActionObservation> {
    this.rememberContext(context);
    const handler = await this.handler();
    return this.normalizeObservation(await handler.observe(this.sandboxContext(context)));
  }

  async discover(context: ProviderContext): Promise<ActionCandidate[]> {
    this.rememberContext(context);
    const handler = await this.handler();
    const actions = await handler.discover(this.sandboxContext(context));
    return actions.slice(0, context.maxActions);
  }

  async execute(action: ActionCandidate, args: Record<string, unknown>, context: ProviderContext): Promise<unknown> {
    this.rememberContext(context);
    const handler = await this.handler();
    return handler.execute(this.sandboxContext(context), action, args);
  }

  acceptResult(action: ActionCandidate, args: Record<string, unknown>, result: unknown): void {
    if (!this.lastContext) return;
    void this.handler().then((handler) => {
      if (!handler.acceptResult) return;
      return handler.acceptResult(this.sandboxContext(this.lastContext!), action, args, result);
    });
  }
}
