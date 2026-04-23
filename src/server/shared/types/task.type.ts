export interface SharedTask {
  id: string;
  type: 'raw' | 'agency' | 'step' | 'command' | 'subagent';
  status?: 'pending' | 'running' | 'completed' | 'failed';
  input?: string | null;
  output?: string | null;
  agencyId?: string | null;
  stepId?: string | null;
  commandId?: string | null;
}
