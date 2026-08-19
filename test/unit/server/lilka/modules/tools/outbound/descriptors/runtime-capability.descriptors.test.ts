import { describe, expect, it } from 'bun:test';
import {
  AGENCY_RUNTIME_CAPABILITIES,
  getAgencyRuntimeCapability,
  SUBAGENCY_RUNTIME_CAPABILITY,
} from '@/server/lilka/tools/outbound/descriptors/runtime-capability.descriptors';

describe('agency runtime capability descriptors', () => {
  it('publishes the complete runtime inventory with concrete schemas', () => {
    const descriptors = [...AGENCY_RUNTIME_CAPABILITIES, SUBAGENCY_RUNTIME_CAPABILITY];
    expect(descriptors.map((item) => item.name)).toEqual([
      'send_task',
      'post_task_comment',
      'list_task_comments',
      'finish_task_with_status',
      'list_executions',
      'read_execution',
      'complete_subagency',
    ]);
    for (const descriptor of descriptors) expect(descriptor.parametersSchema.properties).toBeDefined();
    expect(descriptors.find((item) => item.name === 'send_task')?.parametersSchema.required).toEqual(['instruction', 'targetStepId']);
    expect(descriptors.find((item) => item.name === 'finish_task_with_status')?.parametersSchema.required).toEqual(['status', 'summary']);
    expect(SUBAGENCY_RUNTIME_CAPABILITY.parametersSchema.required).toEqual(['output']);
  });

  it('provides a single descriptor lookup for every agency runtime capability', () => {
    for (const descriptor of [...AGENCY_RUNTIME_CAPABILITIES, SUBAGENCY_RUNTIME_CAPABILITY]) {
      expect(getAgencyRuntimeCapability(descriptor.name)).toBe(descriptor);
    }
    expect(() => getAgencyRuntimeCapability('missing')).toThrow('Unknown agency runtime capability');
  });
});
