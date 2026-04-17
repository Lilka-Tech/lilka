import { trpc } from '@/client/lilka/service';
import type { EntitySelection } from '../components/organisms/RightSidebar/EntityPicker';

export const useEntityInfoData = (selection: EntitySelection | null) => {
  const { data: agent } = trpc.agentRouter.queryAgentById.useQuery(
    { id: selection?.id ?? '' },
    {
      enabled: selection?.type === 'agent' && !!selection?.id,
    },
  );

  const { data: agency } = trpc.agencyRouter.queryAgencyById.useQuery(
    { id: selection?.id ?? '' },
    {
      enabled: selection?.type === 'agency' && !!selection?.id,
    },
  );

  return { agent, agency };
};
