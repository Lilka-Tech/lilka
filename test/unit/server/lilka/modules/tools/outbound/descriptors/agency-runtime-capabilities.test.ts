import { describe, expect, it } from 'bun:test';
import {
  AGENCY_RUNTIME_CAPABILITY_REGISTRY,
  isAgencyRuntimeCapabilityExposed,
  listAgencyRuntimeCapabilities,
} from '@/server/lilka/tools/domain/descriptors/agency-runtime-capabilities';

describe('agency runtime capabilities', () => {
  it('publishes the current runtime inventory without legacy terminal finish tools', () => {
    expect(AGENCY_RUNTIME_CAPABILITY_REGISTRY.map((item) => item.name)).toEqual([
      'send_task',
      'post_task_comment',
      'list_task_comments',
      'list_past_steps',
      'read_past_steps',
    ]);
    expect(AGENCY_RUNTIME_CAPABILITY_REGISTRY.some((item) => item.name === 'finish_task_with_status')).toBe(false);
    expect(AGENCY_RUNTIME_CAPABILITY_REGISTRY.some((item) => item.name === 'complete_subagency')).toBe(false);
  });

  it('exposes routing and collaboration tools according to execution mode', () => {
    expect(isAgencyRuntimeCapabilityExposed('send_task', 'handoff')).toBe(true);
    expect(isAgencyRuntimeCapabilityExposed('send_task', 'task_terminal')).toBe(true);
    expect(isAgencyRuntimeCapabilityExposed('send_task', 'subagency_terminal')).toBe(true);
    expect(isAgencyRuntimeCapabilityExposed('send_task', 'parallel_branch')).toBe(false);

    expect(isAgencyRuntimeCapabilityExposed('list_past_steps', 'subagency_terminal')).toBe(true);
    expect(isAgencyRuntimeCapabilityExposed('read_past_steps', 'parallel_branch')).toBe(true);
  });

  it('filters catalog projections by preview mode', () => {
    const subagencyTerminal = listAgencyRuntimeCapabilities({ previewMode: 'subagency_terminal' }).map((item) => item.name);
    expect(subagencyTerminal).toEqual(['send_task', 'post_task_comment', 'list_task_comments', 'list_past_steps', 'read_past_steps']);
  });
});
