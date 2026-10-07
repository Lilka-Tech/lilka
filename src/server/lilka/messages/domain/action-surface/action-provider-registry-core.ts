import type { ActionProvider } from './action-provider';
import type { ActionSurfaceCompositionOptions } from './action-provider-registry';
import type { ActionProviderFactory } from './action-surface-plugin.types';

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
