import { Injectable } from '@nestjs/common';
import type { GoalDecision } from '../types/goal.types';

@Injectable()
export class GoalOutputEvaluator {
  evaluate(output: string | null | undefined): GoalDecision {
    const text = (output ?? '').trim();
    if (!text) {
      return { decision: 'continue', reason: 'A task completed without an explicit goal decision.' };
    }

    const jsonDecision = this.extractJsonDecision(text);
    if (jsonDecision) return jsonDecision;

    const marker = text.match(/goal_status\s*[:=]\s*(complete|completed|done|success|continue|blocked|failed|fail)/i);
    if (marker) {
      const summary = this.extractSummary(text);
      return { ...this.fromStatus(marker[1], summary ?? text), summary };
    }

    if (/\b(goal|meta)\s+(complete|completed|done|atingida|concluida|concluída)\b/i.test(text)) {
      return { decision: 'complete', reason: 'Output says the goal was completed.', summary: this.extractSummary(text) ?? text };
    }

    if (/\b(blocked|bloquead[oa]|cannot proceed|nao consigo prosseguir|não consigo prosseguir)\b/i.test(text)) {
      return { decision: 'blocked', reason: 'Output says the goal is blocked.', summary: this.extractSummary(text) ?? text };
    }

    return { decision: 'continue', reason: 'No completion or blocked marker found.', summary: this.extractSummary(text) ?? text };
  }

  private extractJsonDecision(text: string): GoalDecision | null {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      const parsed = JSON.parse(match[0]) as Record<string, unknown>;
      const rawStatus = parsed.goalStatus ?? parsed.status ?? parsed.decision;
      const goalComplete = parsed.goalComplete ?? parsed.complete ?? parsed.completed;
      if (typeof goalComplete === 'boolean') {
        return {
          decision: goalComplete ? 'complete' : 'continue',
          reason: 'Parsed boolean goal completion marker.',
          summary: typeof parsed.summary === 'string' ? parsed.summary : null,
        };
      }
      if (typeof rawStatus !== 'string') return null;
      const decision = this.fromStatus(rawStatus, typeof parsed.reason === 'string' ? parsed.reason : 'Parsed JSON goal status.');
      return {
        ...decision,
        summary: typeof parsed.summary === 'string' ? parsed.summary : decision.summary,
      };
    } catch {
      return null;
    }
  }

  private fromStatus(status: string, reason: string): GoalDecision {
    const normalized = status.toLowerCase();
    if (['complete', 'completed', 'done', 'success'].includes(normalized)) return { decision: 'complete', reason };
    if (['blocked'].includes(normalized)) return { decision: 'blocked', reason };
    if (['failed', 'fail'].includes(normalized)) return { decision: 'failed', reason };
    return { decision: 'continue', reason };
  }

  private extractSummary(text: string): string | null {
    const match = text.match(/goal_summary\s*[:=]\s*([\s\S]+)/i);
    return match?.[1]?.trim() || null;
  }
}
