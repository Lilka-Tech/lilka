import { describe, expect, it } from 'bun:test';
import { resolveWorkspacePanel } from '@/client/lilka/features/cowork/components/pages/Workspace/panel-registry';

describe('resolveWorkspacePanel', () => {
  it('returns the component registered for the active panel', () => {
    expect(resolveWorkspacePanel('AGENTS_DASHBOARD')).toBe('AgentsDashboard');
    expect(resolveWorkspacePanel('TRIGGERS_DASHBOARD')).toBe('TriggersDashboard');
  });

  it('falls back to agents dashboard for unknown panels', () => {
    expect(resolveWorkspacePanel('UNKNOWN_PANEL' as never)).toBe('AgentsDashboard');
  });
});
