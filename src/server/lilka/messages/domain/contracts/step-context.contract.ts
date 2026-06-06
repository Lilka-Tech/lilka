export type TaskStepMessageContext = {
  id: string;
  name: string;
  description?: string | null;
  agentId: string;
  agentName?: string | null;
  agencyId?: string | null;
};

export abstract class StepContextContract {
  abstract queryTaskStepContext(stepId: string): Promise<TaskStepMessageContext>;
}
