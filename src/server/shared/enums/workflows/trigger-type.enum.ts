export enum TriggerType {
  FILE_WATCH = 'file-watch',
  CRON = 'cron',
  IDLE = 'idle',
  AGENCY_TASK_COMPLETE = 'agency-task-complete',
  CONVERSATION_END = 'conversation-end',
  AGENT_RESPONSE_COMPLETE = 'agent-response-complete',
  TASK_COMPLETE = 'task-complete',
  ERROR_DETECTED = 'error-detected',
  RECORDING_COMPLETE = 'recording-complete',
  EVAL_RUN_FAILED = 'eval-run-failed',
}
