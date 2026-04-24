import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/response-dtos/agency.response-dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/response-dtos/step.response-dto';

export interface FlowCanvasData {
  agency: AgencyResponse | null;
  agents: AgentResponse[];
  steps: StepResponse[];
  isLoading: boolean;
  errorMessage: string | null;
  refetch: () => Promise<void>;
}

const getErrorMessage = (error: unknown): string | null => {
  if (!error) return null;
  if (error instanceof Error) return error.message;
  return String(error);
};

export function useFlowCanvasData(agencyId: string): FlowCanvasData {
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, { enabled: !!agencyId });
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId }, { enabled: !!agencyId });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();

  return {
    agency: (agencyQuery.data ?? null) as AgencyResponse | null,
    agents: (agentsQuery.data ?? []) as AgentResponse[],
    steps: (stepsQuery.data ?? []) as StepResponse[],
    isLoading: stepsQuery.isLoading || agencyQuery.isLoading || agentsQuery.isLoading,
    errorMessage: getErrorMessage(stepsQuery.error ?? agencyQuery.error ?? agentsQuery.error),
    refetch: async () => {
      await Promise.all([stepsQuery.refetch(), agencyQuery.refetch(), agentsQuery.refetch()]);
    },
  };
}
