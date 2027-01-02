import { describe, expect, it } from 'bun:test';
import {
  actionsForEvent,
  choiceToKind,
  eventsByFamily,
  findEvent,
  HOOK_EVENT_FAMILIES,
  HOOK_EVENTS,
  type HookEventFamily,
} from '@/client/lilka/features/hooks/hook-moments';
import { HookEventNameSchema } from '@/server/shared/hooks';

const ALL_EVENTS = HookEventNameSchema.options;

describe('hook events catalog', () => {
  it('covers exactly the named events from the contract', () => {
    expect(HOOK_EVENTS.map((descriptor) => descriptor.event).sort()).toEqual([...ALL_EVENTS].sort());
    expect(HOOK_EVENTS).toHaveLength(ALL_EVENTS.length);
  });

  it('assigns every event to a known display family', () => {
    for (const descriptor of HOOK_EVENTS) {
      expect(HOOK_EVENT_FAMILIES).toContain(descriptor.family);
    }
  });

  it('groups events by family preserving catalog order', () => {
    const grouped = eventsByFamily();
    expect(grouped.map((group) => group.family)).toEqual([...HOOK_EVENT_FAMILIES]);
    const flattened = grouped.flatMap((group) => group.events.map((descriptor) => descriptor.event));
    // Every catalog event appears exactly once across families.
    expect(flattened.sort()).toEqual([...ALL_EVENTS].sort());
  });

  it('finds a descriptor by event name', () => {
    expect(findEvent('tool_calling_before')?.family).toBe('tool');
    expect(findEvent('session_start')?.family).toBe('session');
    expect(findEvent('subagent_start')?.family).toBe('subagent');
  });

  it('offers compression as an action only in context_compression_before', () => {
    expect(actionsForEvent('context_compression_before')).toContain('compression');
    expect(actionsForEvent('agent_message_after')).not.toContain('compression');
  });

  it('offers agent, agency and script actions at the configured context limit', () => {
    expect(actionsForEvent('context_limit_reached')).toEqual(['agent', 'agency', 'script']);
  });

  it('offers no creation choices for observe-only events', () => {
    for (const event of ['run_cancel', 'subagent_start', 'subagent_stop', 'turn_interrupt'] as const) {
      expect(actionsForEvent(event)).toHaveLength(0);
    }
  });

  it('provides tool-calling actions', () => {
    expect(actionsForEvent('tool_calling_error')).toContain('agent');
    expect(actionsForEvent('tool_calling_after')).toContain('agency');
  });

  it('maps the compression choice to the transform kind', () => {
    expect(choiceToKind('compression')).toBe('transform');
    expect(choiceToKind('agent')).toBe('agent');
  });

  it.each(ALL_EVENTS)('has i18n label/help keys for %s', (event) => {
    const descriptor = findEvent(event)!;
    expect(descriptor.labelKey).toBe(`hooks.event.${event}`);
    expect(descriptor.helpKey).toBe(`hooks.event.${event}.help`);
  });

  it.each(HOOK_EVENT_FAMILIES)('exposes a family key for %s', (family: HookEventFamily) => {
    expect(family.length).toBeGreaterThan(0);
  });
});
