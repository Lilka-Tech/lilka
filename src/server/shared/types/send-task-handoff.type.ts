import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';

export type SendTaskHandoff = {
  instruction: string;
  targetStepId?: string | null;
  label?: AgencyOutcomeLabel | null;
  observations?: string | null;
  artifacts?: string[] | null;
  verification?: string | null;
  walkthrough?: string | null;
};
