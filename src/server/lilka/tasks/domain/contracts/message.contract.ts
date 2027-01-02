import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import type { TaskStepMessageInput, TaskStepMessageResult } from '../types/task.types';

export type HumanGateHandoffMessageInput = {
  taskId: string;
  stepId: string;
  targetStepId: string;
  instruction: string;
  observations?: string | null;
  artifacts?: string[] | null;
  verification?: string | null;
  walkthrough?: string | null;
  label?: AgencyOutcomeLabel | null;
  reviewerName?: string | null;
};

export abstract class MessageContract {
  abstract generateStepMessage(input: TaskStepMessageInput): Promise<TaskStepMessageResult>;
  recordHumanGateHandoff?(_input: HumanGateHandoffMessageInput): Promise<void>;
}
