export const CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE = 'A geração foi interrompida porque o servidor reiniciou. Reenvie a mensagem para continuar.';

export const CONVERSATION_GENERATION_LOST_MESSAGE = 'A geração não foi encontrada neste servidor. Reenvie a mensagem para continuar.';

export function isConversationGenerationActiveStatus(status: string): boolean {
  return status === 'pending' || status === 'running' || status === 'waiting_input';
}
