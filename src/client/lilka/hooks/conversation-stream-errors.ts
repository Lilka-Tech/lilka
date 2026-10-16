import { t as uiText } from '@/client/lilka/i18n';

/** Persistence/DB failures are internal, never a provider exhaustion. */
function isPersistenceErrorMessage(message?: string): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('sqlite_constraint') ||
    lower.includes('sqlite_busy') ||
    lower.includes('sqlite_locked') ||
    lower.includes('unique constraint failed') ||
    lower.includes('database is locked') ||
    lower.includes('trace_event_entity') ||
    lower.includes('queryfailederror') ||
    // TypeORM transaction state-machine errors raised while persisting a
    // completed generation are internal, never a provider exhaustion.
    lower.includes('transaction is not started') ||
    lower.includes('transactionnotstartederror') ||
    lower.includes('transaction already started') ||
    lower.includes('cannot start a transaction within a transaction')
  );
}

function formatInternalError(message?: string): string {
  const summary = uiText('hooks.generation.internal.error');
  const reason = message?.trim();
  return reason && reason !== '[object Object]' && reason !== summary ? `${summary} ${reason}` : summary;
}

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

/**
 * Interruption codes that are safe to auto-resume without user action. These
 * describe transient environment failures (the local service process was
 * restarted / lost its live connection) where replaying the exact same request
 * is expected to succeed. Codes that indicate a persistent or configuration
 * failure (`internal_error`, `fallback_exhausted`) are intentionally excluded
 * because auto-resuming them would loop.
 */
const AUTO_RESUMABLE_INTERRUPTION_CODES: ReadonlySet<string> = new Set(['runtime_restart']);

export function isAutoResumableInterruptionCode(code?: string): boolean {
  return typeof code === 'string' && AUTO_RESUMABLE_INTERRUPTION_CODES.has(code);
}

export function formatStructuredInterruptionMessage(code?: string, message?: string, backend?: string, timeoutMs?: number): string {
  // A persisted run may carry a legacy errorCode (e.g. fallback_exhausted) while
  // its message is actually an internal persistence failure. Trust the message.
  if (code === 'internal_error' || isPersistenceErrorMessage(message)) return formatInternalError(message);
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
  if (code === 'hook_configuration_error') {
    // A lifecycle hook referenced a missing/out-of-scope resource. Surface the real cause
    // instead of the misleading "no configured provider" message.
    return uiText('hooks.generation.hook.configuration.error');
  }
  return formatStreamRecoveryMessage(message || uiText('hooks.generation.error.6eef24'));
}
