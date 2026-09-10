import { t as uiText } from '@/client/lilka/i18n';
export function extractStreamErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const e = err as {
      data?: { error?: { message?: string } };
      message?: string;
      shape?: { message?: string };
    };
    return e.shape?.message || e.data?.error?.message || e.message || uiText('hooks.generation.error.6eef24');
  }
  return uiText('hooks.generation.error.6eef24');
}

export function formatStreamRecoveryMessage(rawMessage: string): string {
  const message = rawMessage.trim() || uiText('hooks.generation.error.6eef24');
  if (message.includes('Reenvie a mensagem') || message.includes('Resend the message')) return message;
  const lower = message.toLowerCase();
  if (lower.includes('lilka_context_preparation_failed')) {
    return uiText('hooks.lilka.could.not.reduce.the.agent.s.minimum.18ca2b', { value0: message });
  }
  const likelyWhy =
    lower.includes('timeout') || lower.includes('timed out')
      ? uiText('hooks.likely.cause.timeout.slow.provider.or.unresponsive.local.tool.71d211')
      : lower.includes('unauthorized') || lower.includes('forbidden') || lower.includes('permission') || lower.includes('denied')
        ? uiText('hooks.likely.cause.credentials.tool.permissions.or.an.unconfigured.provider.a78f90')
        : lower.includes('model') || lower.includes('provider') || lower.includes('api key')
          ? uiText('hooks.likely.cause.incomplete.model.or.provider.settings.on.the.be0e51')
          : uiText('hooks.likely.cause.stream.failure.unavailable.provider.or.an.error.145758');
  return uiText('hooks.generation.was.interrupted.next.step.open.logs.for.6acccc', { value0: message, value1: likelyWhy });
}

export function formatStructuredInterruptionMessage(code?: string, message?: string, backend?: string, timeoutMs?: number): string {
  if (code === 'runtime_restart') return uiText('hooks.generation.was.interrupted.because.the.local.service.restarted.f73fb9');
  if (code === 'stream_idle_timeout') {
    const seconds = timeoutMs && timeoutMs > 0 ? Math.round(timeoutMs / 1000) : 120;
    return (
      message?.trim() ||
      uiText('hooks.provider.did.not.respond.for.seconds.51bd68', { value0: backend || uiText('components.selected.5987e4'), value1: seconds })
    );
  }
  if (code === 'provider_connection_lost')
    return uiText('hooks.the.connection.to.provider.was.interrupted.0fcd27', { value0: backend || uiText('components.selected.5987e4') });
  if (code === 'fallback_exhausted') {
    const summary = uiText('hooks.no.configured.provider.could.complete.generation.08ccd3');
    const reason = message?.trim();
    return reason && reason !== '[object Object]' && reason !== summary ? `${summary} ${reason}` : summary;
  }
  return formatStreamRecoveryMessage(message || uiText('hooks.generation.error.6eef24'));
}
