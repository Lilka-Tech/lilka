import type { ActionCandidate, ActionSurface, ActionSurfaceTraceEvent } from '@/server/shared/types/action-surface';
import type { ActionSurfaceRuntime } from '../../domain/action-surface/action-surface-runtime';

export type AcpSurfaceTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};
/** MCP is transport only: choice selects an action; content submission completes a previously selected action. */
export class AcpActionSurfaceSession {
  private surface?: ActionSurface;
  private pending?: { action: ActionCandidate; version: number };
  private uncertain = false;
  private traceCursor = 0;
  private inFlight = false;
  private choices = 0;
  constructor(
    private readonly runtime: ActionSurfaceRuntime,
    private readonly onTrace?: (event: ActionSurfaceTraceEvent) => void | Promise<void>,
    private readonly maxSteps = 16,
  ) {}
  private async flushTrace(): Promise<void> {
    for (const event of this.runtime.trace.slice(this.traceCursor)) await this.onTrace?.(event);
    this.traceCursor = this.runtime.trace.length;
  }
  async tools(): Promise<AcpSurfaceTool[]> {
    if (this.uncertain || (!this.pending && this.choices >= this.maxSteps)) return [];
    if (this.pending)
      return [
        {
          name: 'provide_generated_fields',
          description: `Produce the declared content for selected action ${this.pending.action.label}. This does not select an action.`,
          inputSchema: {
            type: 'object',
            properties: this.pending.action.generatedFields,
            required: Object.keys(this.pending.action.generatedFields),
            additionalProperties: false,
          },
        },
      ];
    this.surface ??= await this.runtime.discover();
    await this.flushTrace();
    if (!this.surface.actions.length) return [];
    return [
      {
        name: 'choice',
        description: JSON.stringify({
          observations: this.surface.observations,
          actions: this.surface.actions.map((action) => ({
            id: action.id,
            label: action.label,
            description: action.description,
            generatedFields: Object.keys(action.generatedFields),
          })),
        }),
        inputSchema: {
          type: 'object',
          properties: {
            choice: {
              type: 'string',
              enum: this.surface.actions.map((action) => action.id),
            },
          },
          required: ['choice'],
          additionalProperties: false,
        },
      },
    ];
  }
  async submit(name: string, args: Record<string, unknown>): Promise<unknown> {
    if (this.inFlight) throw new Error('ACTION_EXECUTION_IN_PROGRESS');
    this.inFlight = true;
    try {
      return await this.submitExclusive(name, args);
    } finally {
      this.inFlight = false;
    }
  }
  private async submitExclusive(name: string, args: Record<string, unknown>): Promise<unknown> {
    if (this.uncertain) throw new Error('ACTION_EXECUTION_UNCERTAIN');
    let action: ActionCandidate;
    let version: number;
    let generated: Record<string, unknown> = {};
    if (this.pending) {
      if (name !== 'provide_generated_fields') throw new Error('ACTION_GENERATION_REQUIRED');
      ({ action, version } = this.pending);
      generated = args;
    } else {
      if (this.choices >= this.maxSteps) throw new Error('ACTION_STEP_LIMIT');
      if (name !== 'choice' || Object.keys(args).some((key) => key !== 'choice') || typeof args.choice !== 'string') throw new Error('ACTION_CHOICE_REQUIRED');
      await this.tools();
      const selected = this.surface?.actions.find((action) => action.id === args.choice);
      if (!selected || !this.surface) throw new Error('ACTION_NOT_IN_SURFACE');
      this.choices++;
      action = selected;
      version = this.surface.version;
      if (Object.keys(action.generatedFields).length) {
        this.pending = { action, version };
        await this.onTrace?.({
          phase: 'choice',
          at: new Date().toISOString(),
          actionId: action.id,
          providerId: action.providerId,
          detail: { generationRequired: true },
        });
        return {
          generationRequired: true,
          selectedAction: action.label,
          tools: await this.tools(),
        };
      }
    }
    const outcome = await this.runtime.execute(action.id, generated, version);
    await this.flushTrace();
    this.pending = undefined;
    this.uncertain = outcome.uncertain === true;
    this.surface = undefined;
    return { outcome, tools: await this.tools() };
  }
}
