import type { StationHarness } from '@/server/shared/types/agency.type';

export type TaskStepMessageContext = {
  id: string;
  stationHarness?: StationHarness;
  name: string;
  description?: string | null;
  agentId: string;
  agentName?: string | null;
  agencyId?: string | null;
  parallelParentId?: string | null;
  allowedNextStepIds: string[];
  finalStepId?: string | null;
  failStepId?: string | null;
  continuousLoop?: boolean;
  agencyWorkflow?: {
    name: string;
    description: string;
    members: Array<{
      stepId: string;
      stepName: string;
      stepDescription: string | null;
      agentName: string;
      allowedNextStepIds: string[];
    }>;
  } | null;
};

export abstract class StepContextContract {
  abstract queryTaskStepContext(stepId: string): Promise<TaskStepMessageContext>;
}
