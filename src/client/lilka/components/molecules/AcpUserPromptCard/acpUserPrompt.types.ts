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

export type AcpUserPromptState = {
  requestId: string;
  runId: string;
  toolCallId?: string;
  title?: string;
  method: 'cursor/ask_question' | 'elicitation/create';
  questions: AcpUserPromptQuestion[];
  status: 'pending' | 'submitting';
};

export type AcpUserPromptAnswer = {
  questionId: string;
  selectedOptionIds: string[];
};

export type AcpUserPromptOutcome = 'answered' | 'skipped' | 'cancelled' | 'declined';
