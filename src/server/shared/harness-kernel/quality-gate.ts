import type { QualityGateBypass, QualityGateResult } from '@/server/lilka/tasks/domain/use-cases/types';

export function evaluateQualityGate(output: string): QualityGateResult {
  const text = output.trim();
  const lowered = text.toLowerCase();
  const jsonDecision = extractQualityGateJson(text);
  if (jsonDecision) return jsonDecision;

  const fail = /(?:review_status|status|veredito|resultado)\s*[:=]\s*(?:fail|failed|reprovado|rejected|changes_required|request_changes)/i.test(text);
  const pass = /(?:review_status|status|veredito|resultado)\s*[:=]\s*(?:pass|passed|aprovado|approved|ok)/i.test(text);
  const rejected =
    /\b(?:not|não)\s+(?:approved|aprovado)\b/i.test(text) ||
    lowered.includes('changes_required') ||
    lowered.includes('request changes') ||
    lowered.includes('reprovado');
  const approved =
    (/\b(?:approved|aprovado)\b/i.test(text) && !/\b(?:not|não)\s+(?:approved|aprovado)\b/i.test(text)) ||
    (pass && !fail);
  const passed = (pass || approved) && !fail && !rejected;
  return {
    passed,
    feedback: text || 'Quality gate did not produce review feedback.',
  };
}

function extractQualityGateJson(text: string): QualityGateResult | null {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    const parsed = JSON.parse(jsonMatch[0]) as { passed?: unknown; approved?: unknown; feedback?: unknown; status?: unknown };
    const explicitPass = typeof parsed.passed === 'boolean' ? parsed.passed : typeof parsed.approved === 'boolean' ? parsed.approved : undefined;
    if (explicitPass === undefined && typeof parsed.status !== 'string') return null;
    const status = typeof parsed.status === 'string' ? parsed.status.toLowerCase() : '';
    const passed = explicitPass ?? ['pass', 'passed', 'approved', 'aprovado', 'ok'].includes(status);
    const feedback = typeof parsed.feedback === 'string' ? parsed.feedback : text;
    return { passed, feedback };
  } catch {
    return null;
  }
}

export function buildQualityGateRetryInput(feedback: string, failedReviewOutput: string): string {
  return [
    'A etapa de review reprovou a tentativa anterior.',
    '',
    'Feedback do review:',
    feedback,
    '',
    'Saída completa do review:',
    failedReviewOutput,
    '',
    'Retome a partir deste feedback e produza uma nova versão corrigida.',
  ].join('\n');
}

export function buildQualityGateBypassInput(feedback: string, failedReviewOutput: string, stepName: string, attempt: number, maxRetries: number): string {
  return [
    'A etapa de condição atingiu o limite de retries e foi liberada por bypass.',
    '',
    `Step de condição: ${stepName}`,
    `Tentativas: ${attempt}/${maxRetries}`,
    '',
    'Feedback final da condição:',
    feedback,
    '',
    'Saída completa da condição:',
    failedReviewOutput,
    '',
    'Continue para o próximo passo e mantenha explícito no resultado final que houve bypass da condição.',
  ].join('\n');
}

export function appendQualityGateBypassSummary(output: string, bypasses: QualityGateBypass[]): string {
  if (bypasses.length === 0) return output;
  return [
    output,
    '',
    '---',
    'Bypass de condição aplicado:',
    ...bypasses.map(
      (bypass) =>
        `- ${bypass.stepName}: falhou ${bypass.attempt}/${bypass.maxRetries} tentativa(s) e foi liberado por bypass. Feedback final: ${bypass.feedback}`,
    ),
  ].join('\n');
}
