import type { ActionProvider } from './action-provider';
import type { ActionSurfaceCompositionOptions } from './action-provider-registry';

export type ActionProviderFactory = (options: ActionSurfaceCompositionOptions) => ActionProvider | undefined;

export type ActionSurfacePluginKind = 'native' | 'extension';

export type ActionSurfacePluginDescriptor = {
  id: string;
  displayName: string;
  description: string;
  kind: ActionSurfacePluginKind;
  defaultEnabled: boolean;
  requires?: string[];
  factory: ActionProviderFactory;
};
