import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAgentChat } from '../../../hooks/useAgentChat';
import { useAttachments } from '../../../hooks/useAttachments';
import { useModels } from '../../../hooks/useModels';
import { trpc } from '../../../service';
import { Badge } from '../../atoms/Badge/Badge';
import { Button } from '../../atoms/Button/Button';
import { Typography } from '../../atoms/Typography/Typography';
import { ChatInput } from '../../molecules/ChatInput/ChatInput';
import { ChatMessage } from '../../molecules/ChatMessage/ChatMessage';
import { ModelPicker } from '../../molecules/ModelPicker/ModelPicker';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { Toast, useToast } from '../../molecules/Toast/Toast';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './AgentDetail.css';

type ToolPermissionState = 'denied' | 'allowed' | 'ask';
type AgentTab = 'definition' | 'config' | 'test';

export const AgentDetailPage: React.FC = () => {
  const { setActivePanel, selectedAgentId } = useWorkspace();
  const utils = trpc.useUtils();
  const { toast, showError, hideToast } = useToast();
  const chatEndRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<AgentTab>('definition');
  const [systemPromptDraft, setSystemPromptDraft] = useState('');
  const systemPromptTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    data: agent,
    isLoading,
    error,
  } = trpc.agentRouter.queryAgentById.useQuery(selectedAgentId || '', {
    enabled: !!selectedAgentId,
  });

  const { models } = useModels();

  const updateAgent = trpc.agentRouter.updateAgent.useMutation({
    onSuccess: () => {
      utils.agentRouter.queryAgents.invalidate();
      utils.agentRouter.queryAgentById.invalidate(selectedAgentId || '');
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

  const { data: allTools } = trpc.toolRouter.queryTools.useQuery();
  const { data: allSkills } = trpc.skillRouter.querySkills.useQuery();

  const chat = useAgentChat({ agentId: selectedAgentId || '' });
  const { attachments, addFileAttachment, addTextAttachment, removeAttachment, clearAttachments } =
    useAttachments();

  // Sync system prompt draft with server data
  useEffect(() => {
    if (agent?.systemPrompt !== undefined) {
      setSystemPromptDraft(agent.systemPrompt);
    }
  }, [agent?.systemPrompt]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const handleDelete = () => {
    if (!selectedAgentId) return;
    if (confirm('Tem certeza que deseja excluir este agente?')) {
      deleteAgent.mutate(selectedAgentId);
    }
  };

  const handleSend = () => {
    if (chat.input.trim() || attachments.length > 0) {
      chat.sendMessage(chat.input);
      clearAttachments();
    }
  };

  const handleSystemPromptChange = (value: string) => {
    setSystemPromptDraft(value);
    if (systemPromptTimerRef.current) clearTimeout(systemPromptTimerRef.current);
    systemPromptTimerRef.current = setTimeout(() => {
      if (selectedAgentId && value.trim()) {
        updateAgent.mutate({ id: selectedAgentId, systemPrompt: value });
      }
    }, 800);
  };

  const agentToolPermissions = (agent?.toolPermissions || []) as Array<{
    toolId: string;
    needsApproval: boolean;
  }>;
  const agentSkills = (agent?.skills || []) as Array<{ id: string }>;

  const getToolState = useCallback(
    (toolId: string): ToolPermissionState => {
      const perm = agentToolPermissions.find((p) => p.toolId === toolId);
      if (!perm) return 'denied';
      return perm.needsApproval ? 'ask' : 'allowed';
    },
    [agentToolPermissions],
  );

  const handleToolPermissionChange = useCallback(
    (toolId: string, state: ToolPermissionState) => {
      if (!selectedAgentId || !agent) return;
      let newPermissions: Array<{ toolId: string; needsApproval: boolean }>;
      if (state === 'denied') {
        newPermissions = agentToolPermissions.filter((p) => p.toolId !== toolId);
      } else {
        const existing = agentToolPermissions.filter((p) => p.toolId !== toolId);
        newPermissions = [...existing, { toolId, needsApproval: state === 'ask' }];
      }
      updateAgent.mutate({ id: selectedAgentId, toolPermissions: newPermissions });
    },
    [selectedAgentId, agent, agentToolPermissions, updateAgent],
  );

  const handleSkillToggle = useCallback(
    (skillId: string, enabled: boolean) => {
      if (!selectedAgentId || !agent) return;
      const currentIds = agentSkills.map((s) => s.id);
      const newIds = enabled
        ? [...currentIds, skillId]
        : currentIds.filter((id) => id !== skillId);
      updateAgent.mutate({ id: selectedAgentId, skillIds: newIds });
    },
    [selectedAgentId, agent, agentSkills, updateAgent],
  );

  if (!selectedAgentId) {
    return (
      <div className="lilka-agent-detail-page">
        <PanelHeader
          title="Detalhes do Agente"
          icon="sparkles"
          onBack={() => setActivePanel('AGENTS_DASHBOARD')}
        />
        <div className="agent-detail-content">
          <Typography variant="body" color="surface-variant">
            Selecione um agente para ver os detalhes.
          </Typography>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="lilka-agent-detail-page">
        <PanelHeader
          title="Detalhes do Agente"
          icon="sparkles"
          onBack={() => setActivePanel('AGENTS_DASHBOARD')}
        />
        <div className="agent-detail-content">
          <Typography variant="body" color="surface-variant">
            Carregando...
          </Typography>
        </div>
      </div>
    );
  }

  if (error || !agent) {
    return (
      <div className="lilka-agent-detail-page">
        <PanelHeader
          title="Detalhes do Agente"
          icon="sparkles"
          onBack={() => setActivePanel('AGENTS_DASHBOARD')}
        />
        <div className="agent-detail-content">
          <Typography variant="body" color="error">
            Erro ao carregar agente: {error?.message || 'Não encontrado'}
          </Typography>
          <Button variant="primary" onClick={() => setActivePanel('AGENTS_DASHBOARD')}>
            Voltar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="lilka-agent-detail-page">
      <PanelHeader
        title={agent.name}
        icon="sparkles"
        onBack={() => setActivePanel('AGENTS_DASHBOARD')}
      />

      {/* Tabs */}
      <div className="agent-tabs">
        <button
          type="button"
          className={`agent-tab ${activeTab === 'definition' ? 'agent-tab-active' : ''}`}
          onClick={() => setActiveTab('definition')}
        >
          Definição
        </button>
        <button
          type="button"
          className={`agent-tab ${activeTab === 'config' ? 'agent-tab-active' : ''}`}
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
      {activeTab === 'definition' && (
        <div className="agent-tab-content agent-definition-tab">
          <textarea
            className="agent-system-prompt-editor"
            value={systemPromptDraft}
            onChange={(e) => handleSystemPromptChange(e.target.value)}
            placeholder="Descreva a identidade, o papel e as responsabilidades deste agente. Por exemplo: quem ele é, como deve se comportar, qual o tom das respostas, quais tarefas ele deve executar e quais limites deve respeitar."
          />
        </div>
      )}

      {/* Tab: Configuração */}
      {activeTab === 'config' && (
        <div className="agent-tab-content agent-config-tab">
          {/* Modelo */}
          <div className="agent-config-section">
            <Typography variant="title">Modelo</Typography>
            <ModelPicker
              models={models}
              value={(agent as any).model?.id || ''}
              onChange={(modelId) => {
                if (!selectedAgentId) return;
                updateAgent.mutate({ id: selectedAgentId, modelId });
              }}
              placeholder="Selecione um modelo..."
            />
            <div className="agent-info-badges">
              {(agent as any).temperature != null && (
                <Badge label={`Temp: ${(agent as any).temperature}`} variant="outline" size="sm" />
              )}
              {(agent as any).maxTokens != null && (
                <Badge
                  label={`Max Tokens: ${(agent as any).maxTokens}`}
                  variant="outline"
                  size="sm"
                />
              )}
            </div>
          </div>

          {/* Ferramentas */}
          <div className="agent-config-section">
            <Typography variant="title">Ferramentas</Typography>
            <div className="agent-permissions-list">
              {allTools && allTools.length > 0 ? (
                allTools.map((tool: any) => {
                  const state = getToolState(tool.id);
                  return (
                    <div key={tool.id} className="agent-permission-item">
                      <div className="agent-permission-item-info">
                        <span className="agent-permission-item-name">{tool.name}</span>
                        <span className="agent-permission-item-desc">{tool.description}</span>
                      </div>
                      <div className="tool-permission-selector">
                        <button
                          type="button"
                          className={state === 'denied' ? 'active-denied' : ''}
                          onClick={() => handleToolPermissionChange(tool.id, 'denied')}
                        >
                          Negado
                        </button>
                        <button
                          type="button"
                          className={state === 'allowed' ? 'active-allowed' : ''}
                          onClick={() => handleToolPermissionChange(tool.id, 'allowed')}
                        >
                          Permitido
                        </button>
                        <button
                          type="button"
                          className={state === 'ask' ? 'active-ask' : ''}
                          onClick={() => handleToolPermissionChange(tool.id, 'ask')}
                        >
                          Perguntar
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="agent-permissions-empty">
                  <Typography variant="body" color="surface-variant">
                    Nenhuma ferramenta disponível.
                  </Typography>
                </div>
              )}
            </div>
          </div>

          {/* Skills */}
          <div className="agent-config-section">
            <Typography variant="title">Skills</Typography>
            <div className="agent-permissions-list">
              {allSkills && allSkills.length > 0 ? (
                allSkills.map((skill: any) => {
                  const isEnabled = agentSkills.some((s) => s.id === skill.id);
                  return (
                    <div key={skill.id} className="agent-permission-item">
                      <div className="agent-permission-item-info">
                        <span className="agent-permission-item-name">{skill.name}</span>
                        <span className="agent-permission-item-desc">{skill.description}</span>
                      </div>
                      <label className="skill-toggle">
                        <input
                          type="checkbox"
                          checked={isEnabled}
                          onChange={(e) => handleSkillToggle(skill.id, e.target.checked)}
                        />
                        <span className="skill-toggle-track" />
                      </label>
                    </div>
                  );
                })
              ) : (
                <div className="agent-permissions-empty">
                  <Typography variant="body" color="surface-variant">
                    Nenhuma skill disponível.
                  </Typography>
                </div>
              )}
            </div>
          </div>

          {/* Ações */}
          <div className="agent-actions">
            <Button variant="ghost" onClick={handleDelete} style={{ color: 'var(--error)' }}>
              Excluir Agente
            </Button>
          </div>
        </div>
      )}

      {/* Tab: Teste */}
      {activeTab === 'test' && (
        <div className="agent-tab-content agent-test-tab">
          <div className="agent-chat-area">
            {chat.messages.length === 0 && (
              <div className="agent-chat-empty">
                <Typography variant="body" color="surface-variant">
                  Envie uma mensagem para testar o agente.
                </Typography>
              </div>
            )}
            {chat.messages.map((msg) => (
              <ChatMessage
                key={`${msg.role}-${msg.timestamp?.getTime()}-${msg.content.slice(0, 20)}`}
                role={msg.role === 'agency' ? 'assistant' : msg.role}
                content={msg.content}
                chunks={msg.chunks}
                subagents={msg.subagents}
              />
            ))}
            <div ref={chatEndRef} />
          </div>
          <ChatInput
            value={chat.input}
            onChange={(val) => chat.setInput(val)}
            onSend={handleSend}
            attachments={attachments}
            onAddFileAttachment={addFileAttachment}
            onAddTextAttachment={addTextAttachment}
            onRemoveAttachment={removeAttachment}
            disabled={chat.isExecuting}
            placeholder="Digite uma mensagem para testar o agente..."
          />
        </div>
      )}

      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </div>
  );
};
