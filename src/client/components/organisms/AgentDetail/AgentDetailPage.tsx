import type React from 'react';
import { useEffect, useRef } from 'react';
import { useAgentChat } from '../../../hooks/useAgentChat';
import { trpc } from '../../../service';
import { Badge } from '../../atoms/Badge/Badge';
import { Button } from '../../atoms/Button/Button';
import { Typography } from '../../atoms/Typography/Typography';
import { ChatMessage } from '../../molecules/ChatMessage/ChatMessage';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { Toast, useToast } from '../../molecules/Toast/Toast';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './AgentDetail.css';

export const AgentDetailPage: React.FC = () => {
  const { setActivePanel, selectedAgentId } = useWorkspace();
  const utils = trpc.useUtils();
  const { toast, showError, hideToast } = useToast();
  const chatEndRef = useRef<HTMLDivElement>(null);

  const {
    data: agent,
    isLoading,
    error,
  } = trpc.agentRouter.queryAgentById.useQuery(selectedAgentId || '', {
    enabled: !!selectedAgentId,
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

  const chat = useAgentChat({ agentId: selectedAgentId || '' });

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
    if (chat.input.trim()) {
      chat.sendMessage(chat.input);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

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
      <div className="agent-detail-content">
        {/* Agent Info */}
        <div className="agent-info-section">
          <Typography variant="body">{agent.description}</Typography>
          <div className="agent-info-badges">
            {(agent as any).modelId && (
              <Badge
                label={`Modelo: ${String((agent as any).modelId)}`}
                variant="secondary"
                size="sm"
              />
            )}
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
          {agent.systemPrompt && (
            <div className="agent-system-prompt">
              <Typography variant="label" color="surface-variant">
                System Prompt:
              </Typography>
              <pre className="system-prompt-text">{agent.systemPrompt}</pre>
            </div>
          )}
        </div>

        {/* Chat / Execution */}
        <div className="agent-execution-section">
          <Typography variant="title">Executar Agente</Typography>
          <div className="agent-chat-area">
            {chat.messages.length === 0 && (
              <div className="agent-chat-empty">
                <Typography variant="body" color="surface-variant">
                  Envie uma mensagem para executar o agente.
                </Typography>
              </div>
            )}
            {chat.messages.map((msg) => (
              <ChatMessage
                key={`${msg.role}-${msg.timestamp?.getTime()}-${msg.content.slice(0, 20)}`}
                role={msg.role === 'agency' ? 'assistant' : msg.role}
                content={msg.content}
                chunks={msg.chunks}
              />
            ))}
            <div ref={chatEndRef} />
          </div>
          <div className="agent-chat-input" onKeyDown={handleKeyPress}>
            <textarea
              className="agent-input-textarea"
              value={chat.input}
              onChange={(e) => chat.setInput(e.target.value)}
              placeholder="Digite uma mensagem para o agente..."
              disabled={chat.isExecuting}
            />
            <Button
              variant="primary"
              onClick={handleSend}
              disabled={!chat.input.trim() || chat.isExecuting}
            >
              {chat.isExecuting ? 'Executando...' : 'Enviar'}
            </Button>
          </div>
        </div>

        {/* Actions */}
        <div className="agent-actions">
          <Button variant="ghost" onClick={handleDelete} style={{ color: 'var(--error)' }}>
            Excluir Agente
          </Button>
        </div>
      </div>
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </div>
  );
};
