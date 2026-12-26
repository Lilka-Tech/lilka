export enum NotificationType {
  TRIGGER_FAILED = 'trigger_failed',
  TASK_COMPLETED = 'task_completed',
  TASK_FAILED = 'task_failed',
  AGENT_MESSAGE = 'agent_message',
  CONVERSATION_REPLY = 'conversation_reply',
  NEEDS_ATTENTION = 'needs_attention',
  IMPROVEMENT_PROPOSAL = 'improvement_proposal',
  IMPROVEMENT_AWAITING_APPROVAL = 'improvement_awaiting_approval',
  AGENCY_COMPLETED = 'agency_completed',
  AGENCY_FAILED = 'agency_failed',
  HUMAN_GATE_PENDING = 'human_gate_pending',
  TASK_REPORT_READY = 'task_report_ready',
}
