import { DetailPageShell } from '@client/lilka/features/cowork/components/molecules/DetailPageShell/DetailPageShell';
import { PanelHeader } from '@client/lilka/features/cowork/components/molecules/PanelHeader/PanelHeader';
import { usePanel } from '@client/lilka/features/cowork/components/pages/Workspace/WorkspaceContext';
import type React from 'react';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { ToastRenderer } from '@/client/lilka/components/molecules/Toast';
import { AgentConfigTab } from '../AgentConfigTab';
import { AgentDefinitionTab } from '../AgentDefinitionTab';
import { AgentTestTab } from '../AgentTestTab';
import { useAgentConfig } from '../useAgentConfig';
import { useAgentDetailController } from '../useAgentDetailController';
import { useAgentTest } from '../useAgentTest';
import '../AgentDetail.css';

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
        wrapperClassName="lilka-agent-detail-page"
      >
        <div />
      </DetailPageShell>
    );
  }

  const isSystemAgent = SYSTEM_AGENT_NAMES.includes(agent.name);

  return (
    <div className="lilka-agent-detail-page">
      <PanelHeader
        title={agent.name}
        icon="sparkles"
        onBack={() => setActivePanel('AGENTS_DASHBOARD')}
      />

      {/* Tabs */}
      <div className="agent-tabs">
        {!isSystemAgent && (
          <button
            type="button"
            className={`agent-tab ${activeTab === 'definition' ? 'agent-tab-active' : ''}`}
            onClick={() => setActiveTab('definition')}
          >
            Definição
          </button>
        )}
        <button
          type="button"
          className={`agent-tab ${activeTab === 'config' || (isSystemAgent && activeTab === 'definition') ? 'agent-tab-active' : ''}`}
          onClick={() => setActiveTab('config')}
        >
          Configuração
        </button>
        <button
          type="button"
          className={`agent-tab ${activeTab === 'test' ? 'agent-tab-active' : ''}`}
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
