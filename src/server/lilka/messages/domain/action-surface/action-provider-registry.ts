import type { ActionProvider } from './action-provider';
import { ActionSurfaceRuntime, type ActionSurfaceRuntimeOptions } from './action-surface-runtime';
import { CapabilityActionProvider } from './capability-action-provider';
import { FilesystemActionProvider } from './filesystem-action-provider';
import { McpActionProvider } from './mcp-action-provider';
import { SkillsActionProvider } from './skills-action-provider';
export type ActionSurfaceCompositionOptions = Omit<ActionSurfaceRuntimeOptions, 'providers'> & { providers?: ActionProvider[] };
export type ActionProviderFactory = (options: ActionSurfaceCompositionOptions) => ActionProvider | undefined;
/** Explicit composition registry. The decision runtime knows only ActionProvider. */
export class ActionProviderRegistry {
  private readonly factories = new Map<string, ActionProviderFactory>();
  register(id: string, factory: ActionProviderFactory): this {
    if (this.factories.has(id)) throw new Error(`Action provider already registered: ${id}`);
    this.factories.set(id, factory);
    return this;
  }
  create(options: ActionSurfaceCompositionOptions): ActionProvider[] {
    return [...this.factories.values()].flatMap((factory) => {
      const provider = factory(options);
      return provider ? [provider] : [];
    });
  }
}
export function builtinActionProviderRegistry(): ActionProviderRegistry {
  return new ActionProviderRegistry()
    .register('tools', () => new CapabilityActionProvider())
    .register('mcp', () => new McpActionProvider())
    .register('skills', (options) => new SkillsActionProvider(options.attachedSkills))
    .register('filesystem', (options) => (options.workspaceRoot ? new FilesystemActionProvider(options.workspaceRoot) : undefined));
}
export function createActionSurfaceRuntime(options: ActionSurfaceCompositionOptions, registry = builtinActionProviderRegistry()): ActionSurfaceRuntime {
  return new ActionSurfaceRuntime({ ...options, providers: options.providers ?? registry.create(options) });
}
