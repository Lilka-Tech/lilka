import { createHash } from 'node:crypto';
import Ajv from 'ajv';
import type { ActionCandidate, ActionResult, ActionSurface, ActionSurfaceConfig, ActionSurfaceTraceEvent } from '@/server/shared/types/action-surface';
import { ActionSurfaceConfigSchema } from '@/server/shared/types/action-surface';
import type { AttachedSkillMetadata, DomainToolSet } from '@/server/shared/types/message-generation.type';
import type { ActionProvider, ProviderContext } from './action-provider';
import { maxActionsForContextWindow } from './resolve-action-surface-runtime-config';
export type ActionSurfaceRuntimeOptions = {
  resolveTools: () => Promise<DomainToolSet>;
  userMessages: string[];
  workspaceRoot?: string;
  config?: Partial<ActionSurfaceConfig> | null;
  system: 'system1' | 'system2';
  signal?: AbortSignal;
  invokeTool?: (action: ActionCandidate, args: Record<string, unknown>, toolCallId?: string) => Promise<unknown>;
  providers: ActionProvider[];
  attachedSkills?: AttachedSkillMetadata[];
  generationDelegate?: {
    modelId: string;
    generate(action: ActionCandidate, observations: ActionSurface['observations']): Promise<Record<string, unknown>>;
  };
};
export class ActionSurfaceRuntime {
  readonly trace: ActionSurfaceTraceEvent[] = [];
  private readonly config: Required<Pick<ActionSurfaceConfig, 'providerTimeoutMs' | 'maxActions' | 'enabledProviders'>>;
  private readonly providers: ActionProvider[];
  private sourceActions = new Map<string, ActionCandidate>();
  private focusedProvider?: string;
  private blockedActionIds = new Set<string>();
  private surface: ActionSurface = {
    version: 0,
    observations: [],
    actions: [],
  };
  private readonly ajv = new Ajv({ strict: false, validateFormats: false });
  constructor(private readonly options: ActionSurfaceRuntimeOptions) {
    const parsed = ActionSurfaceConfigSchema.parse(options.config ?? {});
    this.config = {
      providerTimeoutMs: parsed.providerTimeoutMs,
      maxActions: parsed.maxActions ?? maxActionsForContextWindow(null),
      enabledProviders: parsed.enabledProviders ?? ['tools', 'mcp', 'skills', 'filesystem'],
    };
    this.providers = options.providers;
  }
  private log(event: Omit<ActionSurfaceTraceEvent, 'at'>) {
    this.trace.push({ ...event, at: new Date().toISOString() });
  }
  private async bounded<T>(operation: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Action provider timed out')), this.config.providerTimeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  private async context(): Promise<ProviderContext> {
    if (this.options.signal?.aborted) throw new Error('Action execution cancelled');
    return {
      tools: await this.bounded(this.options.resolveTools()),
      objective: this.options.userMessages.at(-1) ?? '',
      system: this.options.system,
      canGenerate: this.options.system === 'system2' || !!this.options.generationDelegate,
      maxActions: this.config.maxActions,
      signal: this.options.signal,
    };
  }
  async discover(): Promise<ActionSurface> {
    const context = await this.context();
    const active: ActionProvider[] = [];
    const unavailable: Array<{ observation: { providerId: string; summary: string; error: string }; actions: ActionCandidate[] }> = [];
    for (const provider of this.providers) {
      if (!this.config.enabledProviders.includes(provider.id) || (this.focusedProvider && provider.id !== this.focusedProvider)) continue;
      try {
        if (provider.isAvailable?.(context) ?? true) active.push(provider);
      } catch (error) {
        unavailable.push({
          observation: {
            providerId: provider.id,
            summary: 'Provider unavailable',
            error: error instanceof Error ? error.message : String(error),
          },
          actions: [],
        });
      }
    }
    const hasProviderNavigation =
      !!this.focusedProvider &&
      this.providers.some((provider) => {
        if (provider.id === this.focusedProvider || !this.config.enabledProviders.includes(provider.id)) return false;
        try {
          return provider.isAvailable?.(context) ?? true;
        } catch {
          return false;
        }
      });
    const responses = await Promise.all(
      active.map(async (provider) => {
        try {
          const providerContext = {
            ...context,
            maxActions: this.focusedProvider
              ? this.config.maxActions - (hasProviderNavigation ? 1 : 0)
              : Math.max(2, Math.floor(this.config.maxActions / Math.max(1, active.length))),
          };
          const observation = await this.bounded(provider.observe(providerContext));
          this.log({
            phase: 'observation',
            providerId: provider.id,
            detail: observation,
          });
          const actions = await this.bounded(provider.discover(providerContext));
          this.log({
            phase: 'discovery',
            providerId: provider.id,
            detail: { count: actions.length },
          });
          return { observation, actions };
        } catch (error) {
          return {
            observation: {
              providerId: provider.id,
              summary: 'Provider unavailable',
              error: error instanceof Error ? error.message : String(error),
            },
            actions: [],
          };
        }
      }),
    );
    responses.unshift(...unavailable);
    // Round-robin prevents a large provider from hiding discovery for another domain.
    const actions: ActionCandidate[] = [];
    this.sourceActions.clear();
    for (let index = 0; actions.length < this.config.maxActions - (hasProviderNavigation ? 1 : 0); index++) {
      let found = false;
      for (const response of responses) {
        const discovered = response.actions[index];
        const action = discovered
          ? {
              ...discovered,
              policy: { ...discovered.policy, ...(discovered.toolName ? context.tools[discovered.toolName]?.actionPolicy : {}) },
            }
          : undefined;
        if (!action) continue;
        found = true;
        if (action.policy.allowed && !action.policy.requiresApproval && (context.canGenerate || !Object.keys(action.generatedFields).length)) {
          const delegated = this.options.system === 'system1' && Object.keys(action.generatedFields).length && this.options.generationDelegate;
          const candidateId = delegated
            ? `generate:tool:${action.toolName ?? action.id}${action.id.endsWith(action.toolName ?? '') ? '' : `:${createHash('sha256').update(action.id).digest('hex').slice(0, 8)}`}`
            : action.id;
          const id =
            candidateId.length > 128 || /[^A-Za-z0-9_.:-]/.test(candidateId)
              ? `${delegated ? 'generate:tool' : 'action'}:${createHash('sha256').update(candidateId).digest('hex').slice(0, 24)}`
              : candidateId;
          if (this.sourceActions.has(id) || this.blockedActionIds.has(id)) continue;
          this.sourceActions.set(id, action);
          actions.push({
            ...action,
            id,
            ...(delegated
              ? {
                  generation: { mode: 'delegated' as const, modelId: delegated.modelId },
                  label: `generate:${action.label}`,
                  description: `Delegate only declared content generation to the configured System 2 model, then ${action.description}`,
                }
              : {}),
          });
        }
        if (actions.length >= this.config.maxActions - (hasProviderNavigation ? 1 : 0)) break;
      }
      if (!found) break;
    }
    if (hasProviderNavigation)
      actions.push({
        id: 'surface:providers',
        providerId: 'surface',
        choiceKind: 'navigation',
        label: 'providers',
        description: 'Return to provider discovery',
        fixedArgs: {},
        generatedFields: {},
        policy: { risk: 'low', requiresApproval: false, reversible: true, allowed: true },
      });
    this.surface = {
      version: this.surface.version + 1,
      observations: responses.map((response) => response.observation),
      actions,
    };
    this.log({ phase: 'surface', detail: this.surface });
    return structuredClone(this.surface);
  }
  private assertFixedFields(fixed: Record<string, unknown>, generated: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(fixed)) {
      if (!(key in generated)) continue;
      const actual = generated[key];
      if (typeof value === 'object' && value !== null && !Array.isArray(value) && typeof actual === 'object' && actual !== null && !Array.isArray(actual))
        this.assertFixedFields(value as Record<string, unknown>, actual as Record<string, unknown>);
      else if (JSON.stringify(value) !== JSON.stringify(actual)) throw new Error('FIXED_ARGUMENT_OVERRIDE');
    }
  }
  async generateSelectedFields(actionId: string, surfaceVersion?: number): Promise<Record<string, unknown>> {
    if (surfaceVersion !== undefined && surfaceVersion !== this.surface.version) throw new Error('ACTION_SURFACE_STALE');
    const action = this.surface.actions.find((candidate) => candidate.id === actionId);
    if (!action) throw new Error('ACTION_NOT_IN_SURFACE');
    if (!Object.keys(action.generatedFields).length) return {};
    if (!action.generation || !this.options.generationDelegate || action.generation.modelId !== this.options.generationDelegate.modelId)
      throw new Error('GENERATE_UNAVAILABLE_SYSTEM_ONE');
    this.log({ phase: 'choice', actionId, providerId: action.providerId, detail: { surfaceVersion: this.surface.version } });
    this.log({
      phase: 'generate',
      actionId,
      providerId: action.providerId,
      detail: { status: 'started', fields: Object.keys(action.generatedFields), modelId: action.generation.modelId, delegated: true },
    });
    try {
      const context = await this.context();
      const provider = this.providers.find((item) => item.id === action.providerId);
      if (!provider || !this.config.enabledProviders.includes(provider.id) || !(provider.isAvailable?.(context) ?? true))
        throw new Error('ACTION_PROVIDER_UNAVAILABLE');
      if (action.toolName) {
        const tool = context.tools[action.toolName];
        if (!tool) throw new Error('ACTION_TOOL_REMOVED');
        if (tool.actionPolicy?.allowed === false || tool.actionPolicy?.requiresApproval) throw new Error('ACTION_POLICY_CHANGED');
      }
      const priorResults = this.trace
        .filter((event) => event.phase === 'result')
        .slice(-8)
        .map((event) => ({
          providerId: event.providerId ?? action.providerId,
          summary: JSON.stringify(event.detail).slice(0, 8000),
        }));
      const fields = await this.options.generationDelegate.generate(structuredClone(action), structuredClone([...this.surface.observations, ...priorResults]));
      await this.validate(actionId, fields, surfaceVersion);
      this.log({
        phase: 'generate',
        actionId,
        providerId: action.providerId,
        detail: { status: 'completed', fields: Object.keys(fields), modelId: action.generation.modelId, delegated: true },
      });
      return fields;
    } catch (error) {
      this.log({
        phase: 'generate',
        actionId,
        providerId: action.providerId,
        detail: { status: 'failed', error: error instanceof Error ? error.message : String(error), modelId: action.generation.modelId, delegated: true },
      });
      throw error;
    }
  }
  private materializeArguments(fixed: Record<string, unknown>, generated: Record<string, unknown>): Record<string, unknown> {
    const result = structuredClone({ ...fixed, ...generated });
    for (const [key, value] of Object.entries(fixed)) {
      const actual = generated[key];
      if (typeof value === 'object' && value !== null && !Array.isArray(value) && typeof actual === 'object' && actual !== null && !Array.isArray(actual))
        result[key] = this.materializeArguments(value as Record<string, unknown>, actual as Record<string, unknown>);
    }
    return result;
  }
  async validate(
    actionId: string,
    generated: Record<string, unknown> = {},
    surfaceVersion?: number,
  ): Promise<{ action: ActionCandidate; args: Record<string, unknown> }> {
    if (surfaceVersion !== undefined && surfaceVersion !== this.surface.version) throw new Error('ACTION_SURFACE_STALE');
    const action = this.surface.actions.find((candidate) => candidate.id === actionId);
    if (!action || !action.policy.allowed || action.policy.requiresApproval) throw new Error('ACTION_NOT_IN_SURFACE');
    this.assertFixedFields(action.fixedArgs, generated);
    const keys = Object.keys(action.generatedFields);
    if (this.options.system === 'system1' && keys.length && !action.generation) throw new Error('GENERATE_UNAVAILABLE_SYSTEM_ONE');
    if (Object.keys(generated).some((key) => !keys.includes(key))) throw new Error('GENERATED_FIELD_NOT_DECLARED');
    if (keys.length && !this.ajv.validate({ type: 'object', properties: action.generatedFields, required: keys, additionalProperties: false }, generated))
      throw new Error('GENERATED_FIELDS_INVALID');
    if (action.id === 'surface:providers') return { action: structuredClone(action), args: {} };
    const context = await this.context();
    const provider = this.providers.find((item) => item.id === action.providerId);
    if (!provider || !this.config.enabledProviders.includes(provider.id)) throw new Error('ACTION_PROVIDER_UNAVAILABLE');
    const args = this.materializeArguments(action.fixedArgs, generated);
    if (action.toolName) {
      if (!context.tools[action.toolName]) throw new Error('ACTION_TOOL_REMOVED');
      const policy = context.tools[action.toolName].actionPolicy;
      if (policy?.allowed === false || policy?.requiresApproval) throw new Error('ACTION_POLICY_CHANGED');
      await this.bounded(provider.validate ? provider.validate(this.sourceActions.get(actionId) ?? action, args, context) : Promise.resolve());
    }
    return { action: structuredClone(action), args };
  }
  async execute(actionId: string, generated: Record<string, unknown> = {}, surfaceVersion?: number, toolCallId?: string): Promise<ActionResult> {
    if (surfaceVersion !== undefined && surfaceVersion !== this.surface.version) throw new Error('ACTION_SURFACE_STALE');
    const action = this.surface.actions.find((candidate) => candidate.id === actionId);
    if (!action) throw new Error('ACTION_NOT_IN_SURFACE');
    this.log({
      phase: 'choice',
      actionId,
      providerId: action.providerId,
      detail: { surfaceVersion: this.surface.version },
    });
    let executionStarted = false;
    try {
      if (action.id === 'surface:providers') {
        this.focusedProvider = undefined;
        const outcome: ActionResult = { success: true, action, result: { discovery: true, providers: true } };
        this.log({ phase: 'result', actionId, detail: outcome });
        return outcome;
      }
      this.assertFixedFields(action.fixedArgs, generated);
      const keys = Object.keys(action.generatedFields);
      if (this.options.system === 'system1' && keys.length && !action.generation) throw new Error('GENERATE_UNAVAILABLE_SYSTEM_ONE');
      if (Object.keys(generated).some((key) => !keys.includes(key))) throw new Error('GENERATED_FIELD_NOT_DECLARED');
      if (keys.length) {
        const valid = this.ajv.validate(
          {
            type: 'object',
            properties: action.generatedFields,
            required: keys,
            additionalProperties: false,
          },
          generated,
        );
        if (!valid) throw new Error('GENERATED_FIELDS_INVALID');
        this.log({ phase: 'generate', actionId, detail: { fields: keys } });
      }
      const context = await this.context();
      const provider = this.providers.find((candidate) => candidate.id === action.providerId);
      if (!provider || !this.config.enabledProviders.includes(provider.id)) throw new Error('ACTION_PROVIDER_UNAVAILABLE');
      const args = this.materializeArguments(action.fixedArgs, generated);
      this.log({
        phase: 'execution',
        actionId,
        detail: { toolName: action.toolName, toolCallId },
      });
      let result: unknown;
      if (action.toolName) {
        const tool = context.tools[action.toolName];
        if (!tool) throw new Error('ACTION_TOOL_REMOVED');
        if (tool.actionPolicy?.allowed === false || tool.actionPolicy?.requiresApproval) throw new Error('ACTION_POLICY_CHANGED');
        await this.bounded(provider.validate ? provider.validate(this.sourceActions.get(actionId) ?? action, args, context) : Promise.resolve());
        executionStarted = true;
        result = await (this.options.invokeTool
          ? this.options.invokeTool(action, args, toolCallId)
          : tool.execute
            ? Promise.resolve(tool.execute(args, { abortSignal: this.options.signal }))
            : Promise.reject(new Error('ACTION_EXECUTOR_UNAVAILABLE')));
      } else {
        executionStarted = true;
        result = await provider.execute(this.sourceActions.get(actionId) ?? action, args, context);
      }
      provider.acceptResult?.(this.sourceActions.get(actionId) ?? action, args, result);
      let classified = result;
      if (typeof classified === 'string') {
        try {
          classified = JSON.parse(classified);
        } catch {}
      }
      const failed =
        typeof classified === 'object' &&
        classified !== null &&
        (('success' in classified && classified.success === false) || ('error' in classified && !!classified.error));
      const outcome: ActionResult = { success: !failed, action, result };
      if (!failed) this.focusedProvider = action.providerId;
      this.log({ phase: 'result', actionId, detail: outcome });
      return outcome;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const outcome: ActionResult = {
        success: false,
        action,
        error: message,
        code: message.startsWith('ACTION_') ? message : 'ACTION_EXECUTION_FAILED',
        ...(executionStarted && action.policy.risk !== 'low' ? { uncertain: true } : {}),
      };
      if (outcome.uncertain) this.blockedActionIds.add(actionId);
      this.log({ phase: 'result', actionId, detail: outcome });
      return outcome;
    }
  }
}
