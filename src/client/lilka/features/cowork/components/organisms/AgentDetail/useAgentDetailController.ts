import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/client/lilka/components/molecules/Toast';
import { useConfirm } from '@/client/lilka/hooks/useConfirm';
import { useDebouncedCallback } from '@/client/lilka/hooks/useDebounce';
import { trpc } from '@/client/lilka/service';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';

type AgentTab = 'definition' | 'config' | 'test';

interface AgentModelSummary {
  id: string;
  name?: string;
}

interface AgentSkillRecord {
  id: string;
}

interface AgentToolPermissionRecord {
  toolId: string;
  needsApproval: boolean;
}

export interface AgentDetailData {
  id: string;
  name: string;
  systemPrompt: string;
  model?: AgentModelSummary | null;
  skills?: AgentSkillRecord[];
  toolPermissions?: AgentToolPermissionRecord[];
  temperature?: number | null;
  maxTokens?: number | null;
  inputModalities?: string[] | null;
  outputModalities?: string[] | null;
}

export function useAgentDetailController() {
  const { setActivePanel, selectedAgentId } = useWorkspace();
  const utils = trpc.useUtils();
  const { toast, showError, hideToast } = useToast();
  const { confirm, dialogProps } = useConfirm();

  const [activeTab, setActiveTab] = useState<AgentTab>('definition');
  const [systemPromptDraft, setSystemPromptDraft] = useState('');

  const {
    data: rawAgent,
    isLoading,
    error,
  } = trpc.agentRouter.queryAgentById.useQuery(
    { id: selectedAgentId || '' },
    {
      enabled: !!selectedAgentId,
    },
  );
  const agent = rawAgent as AgentDetailData | undefined;

  const updateAgent = trpc.agentRouter.updateAgent.useMutation({
    onSuccess: () => {
      utils.agentRouter.queryAgents.invalidate();
      utils.agentRouter.queryAgentById.invalidate({ id: selectedAgentId || '' });
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : 'Erro ao atualizar agente';
      showError(message);
    },
  });

  const deleteAgent = trpc.agentRouter.deleteAgent.useMutation({
    onSuccess: () => {
      utils.agentRouter.queryAgents.invalidate();
      setActivePanel('AGENTS_DASHBOARD');
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : 'Erro ao excluir agente';
      showError(message);
    },
  });

  useEffect(() => {
    if (agent?.systemPrompt !== undefined) {
      setSystemPromptDraft(agent.systemPrompt);
    }
  }, [agent?.systemPrompt]);

  const debouncedSavePrompt = useDebouncedCallback((value: string) => {
    if (selectedAgentId && value.trim()) {
      updateAgent.mutate({ id: selectedAgentId, systemPrompt: value });
    }
  });

  const handleSystemPromptChange = useCallback(
    (value: string) => {
      setSystemPromptDraft(value);
      debouncedSavePrompt(value);
    },
    [debouncedSavePrompt],
  );

  const handleDelete = useCallback(async () => {
    if (!selectedAgentId) return;
    const confirmed = await confirm({
      title: 'Excluir Agente',
      message: 'Tem certeza que deseja excluir este agente?',
      confirmLabel: 'Excluir',
    });
    if (confirmed) deleteAgent.mutate({ id: selectedAgentId });
  }, [confirm, deleteAgent, selectedAgentId]);

  return {
    selectedAgentId,
    agent,
    isLoading,
    error,
    activeTab,
    setActiveTab,
    setActivePanel,
    systemPromptDraft,
    handleSystemPromptChange,
    handleDelete,
    updateAgent,
    toast,
    hideToast,
    dialogProps,
  };
}
