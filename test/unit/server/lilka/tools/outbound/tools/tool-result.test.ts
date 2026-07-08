import { describe, expect, it } from 'bun:test';
import { WorkspaceToolResultHelper } from '@/server/lilka/tools/outbound/tools/tool-result';

describe('WorkspaceToolResultHelper.build', () => {
  it('builds a minimal success result with just entity and action', () => {
    const result = WorkspaceToolResultHelper.build('agency', 'created');
    expect(result).toEqual({ success: true, entity: 'agency', action: 'created' });
  });

  it('includes id, name, and navigateTo only when provided', () => {
    const result = WorkspaceToolResultHelper.build('agency', 'updated', {
      id: 'agency-1',
      name: 'ResearchPipeline',
      navigateTo: { panel: 'AGENCY_DETAIL', agencyId: 'agency-1' },
    });

    expect(result).toEqual({
      success: true,
      entity: 'agency',
      action: 'updated',
      id: 'agency-1',
      name: 'ResearchPipeline',
      navigateTo: { panel: 'AGENCY_DETAIL', agencyId: 'agency-1' },
    });
  });

  it('omits falsy id/name/navigateTo rather than including empty values', () => {
    const result = WorkspaceToolResultHelper.build('agent', 'deleted', { id: '', name: undefined, navigateTo: undefined });
    expect(result).toEqual({ success: true, entity: 'agent', action: 'deleted' });
  });

  it('spreads extra fields onto the top-level result', () => {
    const result = WorkspaceToolResultHelper.build('task', 'executed', { extra: { durationMs: 120, tokensUsed: 42 } });
    expect(result).toEqual({ success: true, entity: 'task', action: 'executed', durationMs: 120, tokensUsed: 42 });
  });
});

describe('WorkspaceToolResultHelper.fail', () => {
  it('applies default code, cause, and nextStep when omitted', () => {
    const result = WorkspaceToolResultHelper.fail({ error: 'Agency not found' });

    expect(result).toEqual({
      success: false,
      error: 'Agency not found',
      code: 'WORKSPACE_TOOL_ERROR',
      cause: 'The workspace tool could not complete with the provided input or current configuration.',
      nextStep: 'Review the tool output, correct the input or configuration, then retry the tool call.',
    });
  });

  it('honors explicit code, cause, nextStep, and details', () => {
    const result = WorkspaceToolResultHelper.fail({
      error: 'Step not found',
      code: 'STEP_NOT_FOUND',
      cause: 'The step id does not exist in this agency.',
      nextStep: 'Call list_steps to find a valid step id.',
      details: { agencyId: 'agency-1' },
    });

    expect(result).toEqual({
      success: false,
      error: 'Step not found',
      code: 'STEP_NOT_FOUND',
      cause: 'The step id does not exist in this agency.',
      nextStep: 'Call list_steps to find a valid step id.',
      details: { agencyId: 'agency-1' },
    });
  });

  it('omits details when not provided', () => {
    const result = WorkspaceToolResultHelper.fail({ error: 'boom' });
    expect(result).not.toHaveProperty('details');
  });
});
