export function extractStreamErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const e = err as {
      data?: { error?: { message?: string } };
      message?: string;
      shape?: { message?: string };
    };
    return e.shape?.message || e.data?.error?.message || e.message || 'Erro na geração';
  }
  return 'Erro na geração';
}

export function formatStreamRecoveryMessage(rawMessage: string): string {
  const message = rawMessage.trim() || 'Erro na geração';
  if (message.includes('Reenvie a mensagem')) return message;
  const lower = message.toLowerCase();
  if (lower.includes('lilka_context_preparation_failed')) {
    return `O Lilka não conseguiu reduzir o payload mínimo do agente para a janela disponível: ${message}. A mensagem não chegou ao modelo. O problema foi registrado como uma falha interna de preparação de contexto.`;
  }
  const likelyWhy =
    lower.includes('timeout') || lower.includes('timed out')
      ? 'Provável causa: timeout, provider lento ou ferramenta local sem resposta.'
      : lower.includes('unauthorized') || lower.includes('forbidden') || lower.includes('permission') || lower.includes('denied')
        ? 'Provável causa: credencial, permissão de ferramenta ou provider não configurado.'
        : lower.includes('model') || lower.includes('provider') || lower.includes('api key')
          ? 'Provável causa: modelo ou provider incompleto na configuração do agente.'
          : 'Provável causa: falha no stream, provider indisponível ou erro em uma ferramenta chamada pelo agente.';
  return `A geração foi interrompida: ${message}. ${likelyWhy} Próximo passo: abra Logs para ver o evento completo, ajuste a configuração do agente ou da ferramenta e reenvie a mensagem.`;
}

export function formatStructuredInterruptionMessage(code?: string, message?: string, backend?: string, timeoutMs?: number): string {
  if (code === 'runtime_restart') return 'A geração foi interrompida porque o serviço local reiniciou.';
  if (code === 'stream_idle_timeout') {
    const seconds = timeoutMs && timeoutMs > 0 ? Math.round(timeoutMs / 1000) : 120;
    return message?.trim() || `O provider ${backend || 'selecionado'} ficou ${seconds} segundos sem responder.`;
  }
  if (code === 'provider_connection_lost') return `A conexão com o provider ${backend || 'selecionado'} foi interrompida.`;
  if (code === 'fallback_exhausted') {
    const summary = 'Nenhum provider configurado conseguiu concluir a geração.';
    const reason = message?.trim();
    return reason && reason !== '[object Object]' && reason !== summary ? `${summary} ${reason}` : summary;
  }
  return formatStreamRecoveryMessage(message || 'Erro na geração');
}
