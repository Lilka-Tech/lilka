import type { StreamingPhase } from './StreamingIndicator';

export const DEFAULT_STREAMING_STATUS_PROMPTS: Record<string, string> = {
  connecting: ['Preparando o contexto', 'Conectando ao modelo', 'Organizando a conversa'].join('\n'),
  compacting: ['Compactando o contexto', 'Resumindo o histórico', 'Liberando espaço para continuar'].join('\n'),
  reasoning: ['Analisando a solicitação', 'Conectando os pontos', 'Pensando nos detalhes'].join('\n'),
  toolCalling: ['Executando {tool}', 'Consultando {tool}', 'Trabalhando com {tool}'].join('\n'),
  generating: ['Construindo a resposta', 'Organizando as ideias', 'Finalizando a resposta'].join('\n'),
  awaitingUser: ['Aguardando sua resposta', 'O agente precisa de uma escolha sua', 'Confirme uma opção para continuar'].join('\n'),
};

const promptKeyByPhase: Record<StreamingPhase, string> = {
  connecting: 'connecting',
  compacting: 'compacting',
  reasoning: 'reasoning',
  'tool-calling': 'toolCalling',
  generating: 'generating',
  'awaiting-user': 'awaitingUser',
};

export function resolveStreamingStatusPhrases(phase: StreamingPhase, prompts?: Record<string, string>, toolName?: string): string[] {
  const promptKey = promptKeyByPhase[phase];
  const configured = prompts?.[promptKey];
  const source = configured === undefined ? DEFAULT_STREAMING_STATUS_PROMPTS[promptKey] : configured;
  const phrases = source
    .split('\n')
    .map((phrase) => phrase.trim())
    .filter(Boolean);
  const fallback = DEFAULT_STREAMING_STATUS_PROMPTS[promptKey].split('\n')[0];

  return (phrases.length > 0 ? phrases : [fallback]).map((phrase) => phrase.replaceAll('{tool}', toolName?.trim() || 'uma ferramenta'));
}
