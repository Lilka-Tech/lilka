import type { ActionCandidate } from '@/server/shared/types/action-surface';
import type { ActionProvider, ProviderContext } from '../../domain/action-surface/action-provider';
import { readPolicy } from '../../domain/action-surface/action-provider';
import { buildSendTaskRouteCatalog, validateSendTaskRoute } from '../../domain/services/send-task-route-validation';
import type { AcpOrchestrationSession } from './acp-orchestration.types';
/** Agency routes are discovered from authorized steps, rather than invented in generated content. */
export class AcpOrchestrationActionProvider implements ActionProvider {
  readonly id = 'orchestration';
  private discovered = false;
  private cursor?: string;
  constructor(private readonly session: AcpOrchestrationSession) {}
  async observe() {
    return { providerId: this.id, summary: this.discovered ? 'Authorized agency routes and task collaboration' : 'Agency discovery required' };
  }
  async discover(context: ProviderContext): Promise<ActionCandidate[]> {
    const action = (
      id: string,
      label: string,
      toolName?: string,
      fixedArgs: Record<string, unknown> = {},
      generatedFields: ActionCandidate['generatedFields'] = {},
    ): ActionCandidate => ({
      id,
      providerId: this.id,
      label,
      description: label,
      toolName,
      fixedArgs,
      generatedFields,
      policy: { ...readPolicy, risk: toolName === 'send_task' || toolName === 'post_task_comment' ? 'medium' : 'low' },
    });
    if (!this.discovered) return [action('orchestration:discover', 'Discover authorized agency routes and comments')];
    const actions = [action('orchestration:comments', 'Read task comments', 'list_task_comments', { limit: 25 })];
    if (this.cursor) actions.push(action('orchestration:comments:next', 'Read next comments', 'list_task_comments', { limit: 25, cursor: this.cursor }));
    actions.push(action('orchestration:comment', 'Post a task comment', 'post_task_comment', {}, { body: { type: 'string', minLength: 1 } }));
    const catalog = this.session.stepCatalog ?? buildSendTaskRouteCatalog({ finalStepId: this.session.finalStepId, failStepId: this.session.failStepId });
    for (const entry of catalog)
      for (const label of [undefined, 'concluído', 'falha', 'cancelado']) {
        const validated = validateSendTaskRoute({
          completionMode: this.session.completionMode ?? (this.session.terminalStep ? 'task_terminal' : 'handoff'),
          finalStepId: this.session.finalStepId,
          failStepId: this.session.failStepId,
          allowedNextStepIds: this.session.allowedNextStepIds,
          targetStepId: entry.id,
          label: label ?? null,
          catalog,
        });
        if (!validated.success) continue;
        actions.push(
          action(
            `orchestration:route:${entry.id}:${label ?? 'handoff'}`,
            `Route task to ${entry.name}${label ? ` (${label})` : ''}`,
            'send_task',
            { targetStepId: validated.resolvedStepId, ...(label ? { label } : {}) },
            { instruction: { type: 'string', minLength: 1 } },
          ),
        );
        if (actions.length >= context.maxActions) return actions;
      }
    return actions;
  }
  async execute(action: ActionCandidate, _args: Record<string, unknown>, context: ProviderContext): Promise<unknown> {
    if (!action.toolName) {
      this.discovered = true;
      return { discovery: true };
    }
    const current = await this.discover(context);
    if (!current.some((candidate) => candidate.id === action.id && JSON.stringify(candidate.fixedArgs) === JSON.stringify(action.fixedArgs)))
      throw new Error('ACTION_ROUTE_REVOKED');
    return { validated: true };
  }
  acceptResult(action: ActionCandidate, _args: Record<string, unknown>, result: unknown): void {
    if (action.toolName === 'list_task_comments' && typeof result === 'object' && result && 'nextCursor' in result)
      this.cursor = typeof result.nextCursor === 'string' ? result.nextCursor : undefined;
  }
}
