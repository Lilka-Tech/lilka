import type { AcpUserPrompt, AcpUserPromptQuestion, AcpUserPromptResponse } from '@/server/shared/types/acp-user-prompt.type';
import { buildAcpUserPromptRequestId } from '@/server/shared/types/acp-user-prompt.type';

export function mapCursorAskQuestionParams(
  params: Record<string, unknown> | undefined,
  input: { runId: string; rpcId: number | string },
): AcpUserPrompt | null {
  const questions = Array.isArray(params?.questions) ? params.questions : [];
  const mappedQuestions = questions.flatMap((item): AcpUserPromptQuestion[] => {
    if (!item || typeof item !== 'object') return [];
    const question = item as Record<string, unknown>;
    const id = typeof question.id === 'string' ? question.id.trim() : '';
    const prompt = typeof question.prompt === 'string' ? question.prompt.trim() : '';
    if (!id || !prompt) return [];
    const options = Array.isArray(question.options)
      ? question.options.flatMap((option) => {
          if (!option || typeof option !== 'object') return [];
          const entry = option as Record<string, unknown>;
          const optionId = typeof entry.id === 'string' ? entry.id.trim() : '';
          const label = typeof entry.label === 'string' ? entry.label.trim() : optionId;
          return optionId ? [{ id: optionId, label: label || optionId }] : [];
        })
      : [];
    if (options.length === 0) return [];
    return [
      {
        id,
        prompt,
        allowMultiple: question.allowMultiple === true,
        options,
      },
    ];
  });
  if (mappedQuestions.length === 0) return null;
  return {
    requestId: buildAcpUserPromptRequestId(input.runId, input.rpcId),
    toolCallId: typeof params?.toolCallId === 'string' ? params.toolCallId : undefined,
    title: typeof params?.title === 'string' ? params.title.trim() : undefined,
    questions: mappedQuestions,
    method: 'cursor/ask_question',
  };
}

type JsonSchemaProperty = {
  type?: string;
  enum?: unknown[];
  title?: string;
  description?: string;
  default?: unknown;
};

export function mapElicitationCreateParams(
  params: Record<string, unknown> | undefined,
  input: { runId: string; rpcId: number | string },
): AcpUserPrompt | null {
  if (params?.mode !== 'form') return null;
  const schema = params.requestedSchema;
  if (!schema || typeof schema !== 'object') return null;
  const properties = (schema as Record<string, unknown>).properties;
  if (!properties || typeof properties !== 'object') return null;

  const message = typeof params.message === 'string' ? params.message.trim() : undefined;
  const questions = Object.entries(properties as Record<string, JsonSchemaProperty>).flatMap(([id, property]): AcpUserPromptQuestion[] => {
    if (!property || typeof property !== 'object') return [];
    const enumValues = Array.isArray(property.enum) ? property.enum : [];
    if (enumValues.length === 0) return [];
    const options = enumValues.flatMap((value) => {
      const optionId = typeof value === 'string' ? value.trim() : String(value);
      if (!optionId) return [];
      return [{ id: optionId, label: optionId }];
    });
    if (options.length === 0) return [];
    const prompt = typeof property.title === 'string' && property.title.trim() ? property.title.trim() : id;
    return [{ id, prompt, allowMultiple: false, options }];
  });
  if (questions.length === 0) return null;
  return {
    requestId: buildAcpUserPromptRequestId(input.runId, input.rpcId),
    toolCallId: typeof params.toolCallId === 'string' ? params.toolCallId : undefined,
    title: message,
    questions,
    method: 'elicitation/create',
  };
}

export function toCursorAskQuestionResponse(response: AcpUserPromptResponse) {
  if (response.outcome === 'answered') {
    return {
      outcome: {
        outcome: 'answered' as const,
        answers: (response.answers ?? []).map((answer) => ({
          questionId: answer.questionId,
          selectedOptionIds: answer.selectedOptionIds,
        })),
      },
    };
  }
  if (response.outcome === 'skipped') {
    return { outcome: { outcome: 'skipped' as const, reason: response.reason } };
  }
  return { outcome: { outcome: 'cancelled' as const } };
}

export function toElicitationCreateResponse(response: AcpUserPromptResponse, prompt: AcpUserPrompt) {
  if (response.outcome === 'answered') {
    const content: Record<string, string> = {};
    for (const answer of response.answers ?? []) {
      const question = prompt.questions.find((item) => item.id === answer.questionId);
      const selected = answer.selectedOptionIds[0];
      if (!question || !selected) continue;
      content[question.id] = selected;
    }
    return { action: 'accept' as const, content };
  }
  if (response.outcome === 'declined') return { action: 'decline' as const };
  return { action: 'cancel' as const };
}

export function validateAcpUserPromptResponse(prompt: AcpUserPrompt, response: AcpUserPromptResponse): string | null {
  if (response.outcome === 'skipped' || response.outcome === 'cancelled' || response.outcome === 'declined') return null;
  const answers = response.answers ?? [];
  if (answers.length === 0) return 'Selecione ao menos uma opção antes de confirmar.';
  for (const question of prompt.questions) {
    const answer = answers.find((item) => item.questionId === question.id);
    if (!answer) return `Responda a pergunta "${question.prompt}".`;
    const selected = answer.selectedOptionIds.filter(Boolean);
    if (selected.length === 0) return `Selecione uma opção para "${question.prompt}".`;
    if (!question.allowMultiple && selected.length > 1) return `Escolha apenas uma opção para "${question.prompt}".`;
    const allowed = new Set(question.options.map((option) => option.id));
    if (selected.some((optionId) => !allowed.has(optionId))) return `Opção inválida para "${question.prompt}".`;
  }
  return null;
}
