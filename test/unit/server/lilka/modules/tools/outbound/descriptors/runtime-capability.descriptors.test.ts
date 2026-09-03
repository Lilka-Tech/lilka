import { describe, expect, it } from 'bun:test';
import {
  AGENCY_RUNTIME_CAPABILITIES,
  getAgencyRuntimeCapability,
} from '@/server/lilka/tools/outbound/descriptors/runtime-capability.descriptors';

describe('agency runtime capability descriptors', () => {
  it('publishes the complete runtime inventory with concrete schemas', () => {
    expect(AGENCY_RUNTIME_CAPABILITIES.map((item) => item.name)).toEqual([
      'send_task',
      'post_task_comment',
      'list_task_comments',
      'list_past_steps',
      'read_past_steps',
    ]);
    for (const descriptor of AGENCY_RUNTIME_CAPABILITIES) expect(descriptor.parametersSchema.properties).toBeDefined();
    expect(AGENCY_RUNTIME_CAPABILITIES.find((item) => item.name === 'send_task')?.parametersSchema.required).toEqual(['instruction', 'targetStepId']);
  });

  it('provides a single descriptor lookup for every agency runtime capability', () => {
    for (const descriptor of AGENCY_RUNTIME_CAPABILITIES) {
      expect(getAgencyRuntimeCapability(descriptor.name)).toBe(descriptor);
    }
    expect(() => getAgencyRuntimeCapability('missing')).toThrow('Unknown agency runtime capability');
  });
});
