import { describe, expect, it } from 'bun:test';
import {
  mapCursorAskQuestionParams,
  mapElicitationCreateParams,
  toCursorAskQuestionResponse,
  toElicitationCreateResponse,
  validateAcpUserPromptResponse,
} from '@/server/lilka/messages/domain/services/acp-user-prompt-conversion';
import { type AcpUserPrompt, buildAcpUserPromptRequestId, parseAcpUserPromptRequestId } from '@/server/shared/types/acp-user-prompt.type';

const runId = '11111111-1111-1111-1111-111111111111';

describe('acp-user-prompt.mapper', () => {
  it('preserves string JSON-RPC request IDs, including numeric strings and separators', () => {
    for (const rpcId of ['42', 'permission:pwd/1', '']) {
      expect(parseAcpUserPromptRequestId(buildAcpUserPromptRequestId(runId, rpcId))).toEqual({ runId, rpcId });
    }
    expect(parseAcpUserPromptRequestId(buildAcpUserPromptRequestId(runId, 42))).toEqual({ runId, rpcId: 42 });
  });
  it('maps cursor/ask_question params into a normalized prompt', () => {
    const prompt = mapCursorAskQuestionParams(
      {
        title: 'Escolha uma opção',
        questions: [
          {
            id: 'q1',
            prompt: 'Qual caminho seguir?',
            allowMultiple: false,
            options: [
              { id: 'a', label: 'Opção A' },
              { id: 'b', label: 'Opção B' },
            ],
          },
        ],
      },
      { runId, rpcId: 42 },
    );

    expect(prompt).toEqual({
      requestId: `${runId}:42`,
      title: 'Escolha uma opção',
      method: 'cursor/ask_question',
      questions: [
        {
          id: 'q1',
          prompt: 'Qual caminho seguir?',
          allowMultiple: false,
          options: [
            { id: 'a', label: 'Opção A' },
            { id: 'b', label: 'Opção B' },
          ],
        },
      ],
    });
  });

  it('maps elicitation/create form schemas into a normalized prompt', () => {
    const prompt = mapElicitationCreateParams(
      {
        mode: 'form',
        message: 'Confirme a estratégia',
        requestedSchema: {
          properties: {
            strategy: {
              title: 'Estratégia',
              enum: ['fast', 'safe'],
            },
          },
        },
      },
      { runId, rpcId: 7 },
    );

    expect(prompt?.method).toBe('elicitation/create');
    expect(prompt?.title).toBe('Confirme a estratégia');
    expect(prompt?.questions[0]).toEqual({
      id: 'strategy',
      prompt: 'Estratégia',
      allowMultiple: false,
      options: [
        { id: 'fast', label: 'fast' },
        { id: 'safe', label: 'safe' },
      ],
    });
  });

  it('validates answered responses and serializes provider payloads', () => {
    const prompt: AcpUserPrompt = {
      requestId: `${runId}:1`,
      method: 'cursor/ask_question',
      questions: [{ id: 'q1', prompt: 'Pergunta', allowMultiple: false, options: [{ id: 'a', label: 'A' }] }],
    };
    const response = { outcome: 'answered' as const, answers: [{ questionId: 'q1', selectedOptionIds: ['a'] }] };

    expect(validateAcpUserPromptResponse(prompt, response)).toBeNull();
    expect(toCursorAskQuestionResponse(response)).toEqual({
      outcome: { outcome: 'answered', answers: [{ questionId: 'q1', selectedOptionIds: ['a'] }] },
    });
    expect(toElicitationCreateResponse(response, prompt)).toEqual({ action: 'accept', content: { q1: 'a' } });
  });
});
