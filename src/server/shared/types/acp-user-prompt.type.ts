export type AcpUserPromptOption = {
  id: string;
  label: string;
};

export type AcpUserPromptQuestion = {
  id: string;
  prompt: string;
  allowMultiple: boolean;
  options: AcpUserPromptOption[];
};

export type AcpUserPrompt = {
  requestId: string;
  toolCallId?: string;
  title?: string;
  questions: AcpUserPromptQuestion[];
  method: 'cursor/ask_question' | 'elicitation/create';
};

export type AcpUserPromptAnswer = {
  questionId: string;
  selectedOptionIds: string[];
};

export type AcpUserPromptOutcome = 'answered' | 'skipped' | 'cancelled' | 'declined';

export type AcpUserPromptResponse = {
  outcome: AcpUserPromptOutcome;
  answers?: AcpUserPromptAnswer[];
  reason?: string;
};

export function buildAcpUserPromptRequestId(runId: string, rpcId: number | string): string {
  return typeof rpcId === 'string' ? `${runId}:string:${encodeURIComponent(rpcId)}` : `${runId}:${rpcId}`;
}

export function parseAcpUserPromptRequestId(requestId: string): { runId: string; rpcId: number | string } | null {
  const stringSeparator = requestId.indexOf(':string:');
  if (stringSeparator > 0) {
    try {
      return { runId: requestId.slice(0, stringSeparator), rpcId: decodeURIComponent(requestId.slice(stringSeparator + 8)) };
    } catch {
      return null;
    }
  }
  const separator = requestId.lastIndexOf(':');
  if (separator <= 0) return null;
  const runId = requestId.slice(0, separator);
  const rpcId = Number(requestId.slice(separator + 1));
  if (!runId || !Number.isInteger(rpcId)) return null;
  return { runId, rpcId };
}
