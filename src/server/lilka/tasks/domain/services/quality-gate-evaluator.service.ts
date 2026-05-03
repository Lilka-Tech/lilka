import { Injectable } from '@nestjs/common';
import type { ExecutableAgencyStep, QualityGateBypass, QualityGateResult } from '../../domain/use-cases/types';
import type { StepExecutionRecord } from '../dtos/task.dto';

@Injectable()
export class QualityGateEvaluator {
  evaluate(output: string): QualityGateResult {
    const text = output.trim();
    const lowered = text.toLowerCase();
    const jsonDecision = this.extractJson(text);
    if (jsonDecision) return jsonDecision;

    const fail = /(?:review_status|status|veredito|resultado)\s*[:=]\s*(?:fail|failed|reprovado|rejected|changes_required|request_changes)/i.test(text);
    const pass = /(?:review_status|status|veredito|resultado)\s*[:=]\s*(?:pass|passed|aprovado|approved|ok)/i.test(text);
    const rejected = lowered.includes('changes_required') || lowered.includes('request changes') || lowered.includes('reprovado');
    const approved = lowered.includes('approved') || lowered.includes('aprovado');
    const passed = (pass || approved) && !fail && !rejected;
    return {
      passed,
      feedback: text || 'Quality gate did not produce review feedback.',
    };
  }

  private extractJson(text: string): QualityGateResult | null {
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

  buildRetryInput(originalInput: string, feedback: string, failedReviewOutput: string): string {
    return [
      'A etapa de review reprovou a tentativa anterior.',
      '',
      'Solicitação original:',
      originalInput,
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

  buildBypassInput(originalInput: string, feedback: string, failedReviewOutput: string, stepName: string, attempt: number, maxRetries: number): string {
    return [
      'A etapa de condição atingiu o limite de retries e foi liberada por bypass.',
      '',
      `Step de condição: ${stepName}`,
      `Tentativas: ${attempt}/${maxRetries}`,
      '',
      'Solicitação original:',
      originalInput,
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

  appendBypassSummary(output: string, bypasses: QualityGateBypass[]): string {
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

  updateLastCompletedStepOutput(stepExecutions: StepExecutionRecord[], output: string): void {
    for (let index = stepExecutions.length - 1; index >= 0; index -= 1) {
      if (stepExecutions[index].status !== 'completed') continue;
      stepExecutions[index] = {
        ...stepExecutions[index],
        output,
      };
      return;
    }
  }
}
