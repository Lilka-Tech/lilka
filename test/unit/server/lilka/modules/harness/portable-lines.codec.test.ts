import { describe, expect, it } from 'bun:test';
import { PortableResourcePaths } from '@/server/lilka/harness/portable-resources/portable-resource.paths';
import { PortableAgencyCodec } from '@/server/shared/portable/portable-resource.codecs';

describe('Portable Lines & Stations (.agents/lines/)', () => {
  it('resolves canonical .agents/lines/ paths', () => {
    expect(PortableResourcePaths.line('feature-delivery')).toBe('lines/feature-delivery/line.md');
    expect(PortableResourcePaths.lineTask('feature-delivery', 'task-1')).toBe('lines/feature-delivery/tasks/task-1.md');
    expect(PortableResourcePaths.lineConversation('feature-delivery', 'conv-1')).toBe('lines/feature-delivery/conversations/conv-1.md');
  });

  it('round-trips line.md frontmatter using stations and sub_line keys', () => {
    const source = `---
id: 33333333-3333-4333-8333-333333333399
name: Delivery Line
entry: station:1
stations:
  - id: station:1
    name: Implementation
    agent: agent:1
    next:
      - station:2
  - id: station:2
    name: QA Gate
    kind: quality_gate
    sub_line: line:qa-gate
    next:
      - station:1
---

Quality-first delivery line.
`;
    const parsed = PortableAgencyCodec.parse(source);
    expect(parsed.metadata.name).toBe('Delivery Line');
    expect(parsed.metadata.description).toBe('Quality-first delivery line.');
    expect(parsed.config.steps).toHaveLength(2);
    expect(parsed.config.steps[0]?.name).toBe('Implementation');
    expect(parsed.config.steps[1]?.subAgencyRef).toBe('line:qa-gate');
    expect(parsed.config.steps[1]?.allowedNextStepIds).toEqual(['station:1']);

    const serialized = PortableAgencyCodec.serialize(parsed);
    expect(serialized).toContain('stations:');
    expect(serialized).toContain('sub_line: line:qa-gate');
    expect(serialized).not.toContain('sub_agency:');
    expect(PortableAgencyCodec.parse(serialized)).toEqual(parsed);
  });

  it('round-trips continuous_loop and accepts entry_station alias in .agents/lines/ frontmatter', () => {
    const source = `---
id: 3496005b-ce1a-4578-8adc-d911dc1de33d
name: engine-autotune
entry_station: step:plan
continuous_loop: true
stations:
  - id: step:plan
    name: Planejador
    agent: agent:planner
    next:
      - step:impl
  - id: step:impl
    name: Implementador
    agent: agent:impl
    next:
      - step:review
  - id: step:review
    name: Reviewer
    kind: quality_gate
    agent: agent:review
    next:
      - step:eval
      - step:impl
  - id: step:eval
    name: Avaliador
    agent: agent:eval
    next:
      - step:impl
      - step:plan
---

Continuous Metal engine optimization line.
`;
    const parsed = PortableAgencyCodec.parse(source);
    expect(parsed.config.entryStepId).toBe('step:plan');
    expect(parsed.config.continuousLoop).toBe(true);
    expect(parsed.config.steps).toHaveLength(4);
    expect(parsed.config.steps[3]?.allowedNextStepIds).toEqual(['step:impl', 'step:plan']);

    const serialized = PortableAgencyCodec.serialize(parsed);
    expect(serialized).toContain('entry: step:plan');
    expect(serialized).toContain('continuous_loop: true');
    expect(PortableAgencyCodec.parse(serialized)).toEqual(parsed);
  });
});
