import { useCallback, useRef, useState } from 'react';
import { config } from '../config';
import { trpc } from '../service';
import type { ChatMessage } from '../types';
import { executeStream, type SubagentStreamEvent } from '../utils/stream';
import { createStreamParser, type StreamChunk } from '../utils/stream-parser';

const { trpcUrl: TRPC_URL } = config;

export interface SubagentState {
  id: string;
  depth: number;
  role: string;
  text: string;
  status: 'running' | 'done' | 'error';
}

export interface ChatMessageWithChunks extends ChatMessage {
  chunks?: StreamChunk[];
  isError?: boolean;
  subagents?: Map<string, SubagentState>;
}

export interface UseAgentChatOptions {
  agentId: string;
}

function formatErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);

  if (msg.includes('No procedure found')) {
    return 'Serviço de conversação indisponível. Reinicie o servidor.';
  }
  if (msg.includes('Agent model not found') || msg.includes('model not found')) {
    return 'Este agente não tem um modelo configurado. Vá em Agentes, edite-o e selecione um modelo com provedor configurado.';
  }
  if (msg.includes('selection conditions') || msg.includes('find a single row')) {
    return 'Configurações do usuário não encontradas. Abra Configurações (⚙️) e configure um provedor com chave de API primeiro.';
  }
  if (
    msg.includes('API key') ||
    msg.includes('apiKey') ||
    msg.includes('Unauthorized') ||
    msg.includes('401')
  ) {
    return 'Chave de API não configurada ou inválida. Abra Configurações (⚙️) → Provedores e adicione sua chave de API.';
  }
  if (msg.includes('Provider') && msg.includes('not supported')) {
    return `Provedor não suportado. Verifique a configuração do modelo nas Configurações.`;
  }
  if (msg.includes('status 500') || msg.includes('INTERNAL_SERVER_ERROR')) {
    return 'Erro interno do servidor. Verifique se o modelo e provedor estão configurados corretamente em Configurações → Provedores.';
  }
  if (msg.includes('status 404')) {
    return 'Endpoint não encontrado. O servidor pode precisar ser reiniciado.';
  }
  if (msg.includes('Network error') || msg.includes('Failed to fetch')) {
    return 'Erro de conexão. Verifique se o servidor está rodando.';
  }

  return `Erro: ${msg}`;
}

export function useAgentChat(options: UseAgentChatOptions) {
  const { agentId } = options;
  const [messages, setMessages] = useState<ChatMessageWithChunks[]>([]);
  const [input, setInput] = useState('');
  const [isExecuting, setIsExecuting] = useState(false);
  const conversationIdRef = useRef<string | null>(null);

  const createConversation = trpc.conversationsRouter.createConversation.useMutation();

  const addErrorMessage = useCallback((err: unknown) => {
    const errorText = formatErrorMessage(err);
    setMessages((prev) => [
      ...prev,
      { role: 'assistant', content: errorText, timestamp: new Date(), isError: true },
    ]);
  }, []);

  const sendMessage = useCallback(
    async (content: string) => {
      if (!agentId || !content) return;

      setInput('');
      setMessages((prev) => [...prev, { role: 'user', content, timestamp: new Date() }]);
      setIsExecuting(true);

      try {
        if (!conversationIdRef.current) {
          const conversation = await createConversation.mutateAsync({});
          conversationIdRef.current = conversation.id;
        }

        const parser = createStreamParser();
        let fullResponse = '';
        const subagentsMap = new Map<string, SubagentState>();

        const updateAssistantMessage = () => {
          setMessages((prev) => {
            const lastMsg = prev[prev.length - 1];
            const msgData: ChatMessageWithChunks = {
              role: 'assistant',
              content: fullResponse,
              timestamp: lastMsg?.role === 'assistant' && !lastMsg.isError ? lastMsg.timestamp : new Date(),
              chunks: [...parser.chunks],
              subagents: new Map(subagentsMap),
            };
            if (lastMsg?.role === 'assistant' && !lastMsg.isError) {
              return [...prev.slice(0, -1), msgData];
            }
            return [...prev, msgData];
          });
        };

        await executeStream({
          trpcUrl: TRPC_URL,
          procedure: 'agentRouter.onExecute',
          input: {
            agentId,
            userPrompt: content,
            conversationId: conversationIdRef.current,
          },
          onChunk: (chunk) => {
            parser.addChunk(chunk);
            fullResponse += chunk;
            updateAssistantMessage();
          },
          onSubagentEvent: (event: SubagentStreamEvent) => {
            switch (event.type) {
              case 'subagent-start':
                subagentsMap.set(event.subagentId, {
                  id: event.subagentId,
                  depth: event.depth,
                  role: event.role || 'Subagent',
                  text: '',
                  status: 'running',
                });
                break;
              case 'subagent-text-delta':
                {
                  const existing = subagentsMap.get(event.subagentId);
                  if (existing) {
                    existing.text += event.text || '';
                  }
                }
                break;
              case 'subagent-done':
                {
                  const existing = subagentsMap.get(event.subagentId);
                  if (existing) {
                    existing.status = 'done';
                    existing.text = event.result || existing.text;
                  }
                }
                break;
              case 'subagent-error':
                {
                  const existing = subagentsMap.get(event.subagentId);
                  if (existing) {
                    existing.status = 'error';
                    existing.text = event.error || 'Unknown error';
                  }
                }
                break;
            }
            updateAssistantMessage();
          },
          onError: (err) => addErrorMessage(err),
        });
      } catch (err) {
        addErrorMessage(err);
      } finally {
        setIsExecuting(false);
      }
    },
    [agentId, createConversation, addErrorMessage],
  );

  const resetChat = useCallback(() => {
    setMessages([]);
    conversationIdRef.current = null;
  }, []);

  return { messages, input, setInput, isExecuting, sendMessage, resetChat };
}
