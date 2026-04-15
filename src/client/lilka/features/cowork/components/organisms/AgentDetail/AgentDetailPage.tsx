import type React from 'react';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { ToastRenderer } from '@/client/lilka/components/molecules/Toast';
import { DetailPageShell } from '../../DetailPageShell/DetailPageShell';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { usePanel } from '../../pages/Workspace/WorkspaceContext';
import { AgentConfigTab } from './AgentConfigTab';
import { AgentDefinitionTab } from './AgentDefinitionTab';
import { AgentTestTab } from './AgentTestTab';
import { useAgentConfig } from './useAgentConfig';
import { useAgentDetailController } from './useAgentDetailController';
import { useAgentTest } from './useAgentTest';
import { cn } from '@/client/lilka/lib/utils';

const SYSTEM_AGENT_NAMES = ['Assistente Geral', 'Turbo'];

export const AgentDetailPage: React.FC = () => {
  const { setActivePanel } = usePanel();
  const controller = useAgentDetailController();
  const {
    selectedAgentId,
    agent,
    isLoading,
    error,
    activeTab,
    setActiveTab,
    systemPromptDraft,
    handleSystemPromptChange,
    handleDelete,
    updateAgent,
    toast,
    hideToast,
    dialogProps,
  } = controller;

  const config = useAgentConfig({
    agentId: selectedAgentId,
    agent,
    updateAgent,
  });

  const test = useAgentTest({ agentId: selectedAgentId || '' });

  if (!selectedAgentId || isLoading || error || !agent) {
    return (
      <DetailPageShell
        title="Detalhes do Agente"
        icon="bot"
        isSelected={!!selectedAgentId}
        isLoading={isLoading}
        error={error || (!isLoading && !agent)}
        entityName="agente"
        onBack={() => setActivePanel('AGENTS_DASHBOARD')}
        wrapperClassName="flex flex-1 flex-col h-full"
      >
        <div />
      </DetailPageShell>
    );
  }

  const isSystemAgent = SYSTEM_AGENT_NAMES.includes(agent.name);

  return (
    <div className="flex flex-1 flex-col h-full">
      <PanelHeader
        title={agent.name}
        icon="sparkles"
        onBack={() => setActivePanel('AGENTS_DASHBOARD')}
      />

      {/* Tabs */}
      <div className="flex shrink-0 border-b border-[var(--outline-variant)]">
        {!isSystemAgent && (
          <button
            type="button"
            className={cn(
              'flex-1 cursor-pointer border-0 border-b-2 border-transparent bg-transparent px-[var(--spacing-4)] py-[var(--spacing-3)] text-sm font-medium text-[var(--on-surface-variant)] transition-colors hover:border-b-[var(--outline-variant)] hover:text-[var(--on-surface)]',
              activeTab === 'definition' && 'border-b-accent text-accent',
            )}
            onClick={() => setActiveTab('definition')}
          >
            Definição
          </button>
        )}
        <button
          type="button"
          className={cn(
            'flex-1 cursor-pointer border-0 border-b-2 border-transparent bg-transparent px-[var(--spacing-4)] py-[var(--spacing-3)] text-sm font-medium text-[var(--on-surface-variant)] transition-colors hover:border-b-[var(--outline-variant)] hover:text-[var(--on-surface)]',
            (activeTab === 'config' || (isSystemAgent && activeTab === 'definition')) &&
              'border-b-accent text-accent',
          )}
          onClick={() => setActiveTab('config')}
        >
          Configuração
        </button>
        <button
          type="button"
          className={cn(
            'flex-1 cursor-pointer border-0 border-b-2 border-transparent bg-transparent px-[var(--spacing-4)] py-[var(--spacing-3)] text-sm font-medium text-[var(--on-surface-variant)] transition-colors hover:border-b-[var(--outline-variant)] hover:text-[var(--on-surface)]',
            activeTab === 'test' && 'border-b-accent text-accent',
          )}
          onClick={() => setActiveTab('test')}
        >
          Teste
        </button>
      </div>

      {/* Tab: Definição */}
      {activeTab === 'definition' && !isSystemAgent && (
        <AgentDefinitionTab
          systemPromptDraft={systemPromptDraft}
          onSystemPromptChange={handleSystemPromptChange}
        />
      )}

      {/* Tab: Configuração */}
      {(activeTab === 'config' || (isSystemAgent && activeTab === 'definition')) && (
        <AgentConfigTab
          config={config}
          selectedAgentId={selectedAgentId || ''}
          model={agent.model}
          temperature={agent.temperature}
          maxTokens={agent.maxTokens}
          inputModalities={(agent as any).inputModalities}
          outputModalities={(agent as any).outputModalities}
          onModelChange={(modelId) => updateAgent.mutate({ id: selectedAgentId || '', modelId })}
          onDelete={handleDelete}
        />
      )}

      {/* Tab: Teste */}
      {activeTab === 'test' && (
        <AgentTestTab test={test} inputModalities={(agent as any).inputModalities} />
      )}

      <ToastRenderer toast={toast} hideToast={hideToast} />
      <ConfirmDialog {...dialogProps} />
    </div>
  );
};
