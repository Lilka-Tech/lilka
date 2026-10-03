import {
  type DeclarativeDiscoverAction,
  type DeclarativeManifest,
  extensionProviderId,
} from '@/server/lilka/plugins/domain/action-surface/declarative-action-surface-manifest.schema';
import type { ActionCandidate, ActionFieldSchema, ActionPolicy } from '@/server/shared/types/action-surface';
import type { ActionProvider, ProviderContext } from './action-provider';
import { readPolicy } from './action-provider';

type DynamicDiscoverAction = {
  id: string;
  label: string;
  description?: string;
  fixedArgs: Record<string, unknown>;
  navigateTo: string;
};

function readPath(value: unknown, path: string): unknown {
  let current: unknown = value;
  for (const segment of path.split('.')) {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function applyTemplate(template: string, item: Record<string, unknown>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(item[key] ?? ''));
}

export class DeclarativeActionSurfaceProvider implements ActionProvider {
  readonly id: string;
  private stateId: string;
  private dynamic: DynamicDiscoverAction[] = [];

  constructor(private readonly manifest: DeclarativeManifest) {
    this.id = extensionProviderId(manifest.id);
    this.stateId = manifest.initialState ?? manifest.states[0]!.id;
  }

  isAvailable(context: ProviderContext): boolean {
    const requiredTools = this.manifest.requires?.tools ?? [];
    if (requiredTools.length && !requiredTools.every((name) => !!context.tools[name])) return false;
    return true;
  }

  private currentState() {
    return this.manifest.states.find((state) => state.id === this.stateId) ?? this.manifest.states[0]!;
  }

  async observe() {
    const state = this.currentState();
    return {
      providerId: this.id,
      summary: state.observe ?? `${this.manifest.displayName}: ${state.id}`,
    };
  }

  private materialize(action: DeclarativeDiscoverAction | DynamicDiscoverAction, context: ProviderContext): ActionCandidate {
    const state = this.currentState();
    const actionId = `${this.id}:${state.id}:${action.id}`;
    const policy: ActionPolicy = { ...readPolicy };
    const discover = 'toolName' in action ? (action as DeclarativeDiscoverAction) : undefined;
    const toolName = discover?.toolName;
    if (toolName && context.tools[toolName]?.actionPolicy) {
      Object.assign(policy, context.tools[toolName]!.actionPolicy);
    }
    return {
      id: actionId,
      providerId: this.id,
      label: action.label,
      description: action.description ?? action.label,
      toolName,
      fixedArgs: structuredClone(action.fixedArgs),
      generatedFields: structuredClone(discover?.generatedFields ?? {}) as Record<string, ActionFieldSchema>,
      policy,
    };
  }

  async discover(context: ProviderContext): Promise<ActionCandidate[]> {
    const state = this.currentState();
    const staticActions = state.discover.map((action) => this.materialize(action, context));
    const dynamicActions = this.dynamic.map((action) => this.materialize(action, context));
    return [...staticActions, ...dynamicActions].slice(0, context.maxActions);
  }

  private parseActionId(actionId: string): { stateId: string; actionKey: string } | undefined {
    const prefix = `${this.id}:`;
    if (!actionId.startsWith(prefix)) return undefined;
    const rest = actionId.slice(prefix.length);
    const state = this.manifest.states.find((item) => rest.startsWith(`${item.id}:`));
    if (!state) return undefined;
    return { stateId: state.id, actionKey: rest.slice(state.id.length + 1) };
  }

  acceptResult(action: ActionCandidate, _args: Record<string, unknown>, result: unknown): void {
    const parsed = this.parseActionId(action.id);
    if (!parsed) return;
    const state = this.manifest.states.find((item) => item.id === parsed.stateId);
    const definition = state?.discover.find((item) => item.id === parsed.actionKey);
    if (!definition) {
      const dynamic = this.dynamic.find((item) => item.id === parsed.actionKey || parsed.actionKey.startsWith(`${item.id}:`));
      if (dynamic) {
        this.stateId = dynamic.navigateTo;
        this.dynamic = [];
      }
      return;
    }
    if (definition.navigateTo) {
      this.stateId = definition.navigateTo;
      this.dynamic = [];
      return;
    }
    if (definition.expandResult) {
      let payload = result;
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload);
        } catch {
          return;
        }
      }
      const items = readPath(payload, definition.expandResult.path);
      if (!Array.isArray(items)) return;
      this.dynamic = items
        .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
        .slice(0, 32)
        .map((item, index) => {
          const bindArgs = Object.fromEntries(Object.entries(definition.expandResult!.bindArgs).map(([arg, field]) => [arg, item[field]]));
          return {
            id: `${definition.id}:item:${index}`,
            label: applyTemplate(`{{${definition.expandResult!.labelField}}}`, item),
            description: definition.expandResult!.descriptionField ? applyTemplate(`{{${definition.expandResult!.descriptionField}}}`, item) : undefined,
            fixedArgs: bindArgs,
            navigateTo: definition.expandResult!.navigateTo,
          };
        });
      this.stateId = state!.id;
    }
  }

  async execute(action: ActionCandidate, args: Record<string, unknown>, context: ProviderContext): Promise<unknown> {
    if (action.toolName) throw new Error('Declarative action surfaces execute through authorized tools');
    const parsed = this.parseActionId(action.id);
    const dynamic = parsed ? this.dynamic.find((item) => parsed.actionKey === item.id || parsed.actionKey.startsWith(`${item.id}:`)) : undefined;
    if (dynamic) {
      this.stateId = dynamic.navigateTo;
      this.dynamic = [];
      return { navigation: true, state: this.stateId, args };
    }
    const definition = parsed
      ? this.manifest.states.find((item) => item.id === parsed.stateId)?.discover.find((item) => item.id === parsed.actionKey)
      : undefined;
    if (definition?.navigateTo) {
      this.stateId = definition.navigateTo;
      this.dynamic = [];
      return { navigation: true, state: this.stateId, args };
    }
    if (!Object.keys(context.tools).length) return { ok: true, args };
    throw new Error('ACTION_EXECUTOR_UNAVAILABLE');
  }
}
