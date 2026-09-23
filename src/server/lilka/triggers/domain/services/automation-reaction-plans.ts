export type AutomationKind = 'conversation-title' | 'memory-extraction' | 'self-improvement' | 'chronicle' | 'activity' | 'schedule';
export interface AutomationReactionPlan {
  kind: AutomationKind;
  target: 'agent' | 'tool' | 'agency-tool';
  ownerType: 'user' | 'project' | 'agent';
  ownerId: string;
  trigger: { kind: 'manual' | 'schedule' | 'condition'; id: string };
  actionId: string;
}

export class AutomationReactionPlans {
  constructor(private readonly dispatch: (input: { id: string; hookExecutionId: string; actionId: string; plan: AutomationReactionPlan }) => Promise<void>) {}
  async run(plan: AutomationReactionPlan, hookExecutionId: string) {
    const id = `${hookExecutionId}:${plan.actionId}`;
    try {
      await this.dispatch({ id, hookExecutionId, actionId: plan.actionId, plan });
      return { status: 'dispatched' as const, provenance: { scope: `${plan.ownerType}:${plan.ownerId}`, trigger: plan.trigger } };
    } catch (error) {
      return {
        status: 'failed' as const,
        errorCode: error instanceof Error ? error.message : 'HOOK_AUTOMATION_FAILED',
        provenance: { scope: `${plan.ownerType}:${plan.ownerId}`, trigger: plan.trigger },
      };
    }
  }
}
