export enum ConversationMessageType {
  TEXT_DELTA = 'text-delta',
  REASONING = 'reasoning',
  TOOL_CALL = 'tool-call',
  TOOL_RESULT = 'tool-result',
  STEP_START = 'step-start',
  STEP_DONE = 'step-done',
  QUALITY_GATE_RESULT = 'quality-gate-result',
  ERROR = 'error',
  DONE = 'done',
}
