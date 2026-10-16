import type { DecisionQuestion } from '@/server/lilka/messages/outbound/adapters/typesafe-question.codec';
import type { HookDecisionQuestion } from '@/server/shared/hooks/hook-decision-prelude.schema';

export function hookDecisionQuestionsToCodec(questions: HookDecisionQuestion[]): DecisionQuestion[] {
  return questions.map((question) => {
    if (question.kind === 'noul') {
      return {
        kind: 'noul',
        id: question.id,
        prompt: question.prompt,
        trueDescription: question.trueDescription,
        falseDescription: question.falseDescription,
      };
    }
    if (question.kind === 'choice') {
      return {
        kind: 'choice',
        id: question.id,
        prompt: question.prompt,
        options: question.options.map((option) => ({ id: option.id, description: option.description })),
      };
    }
    return {
      kind: 'score',
      id: question.id,
      prompt: question.prompt,
      legend: question.legend.map((level) => ({ id: level.id, label: level.label, value: level.value })),
    };
  });
}
