import { expect, it } from 'bun:test';
import {
  INVESTIGATIVE_MEMORY_CURATOR_SYSTEM_PROMPT,
  MEMORY_MANAGER_PROMPT_VERSION,
  OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT,
} from '@/server/lilka/agents/outbound/seed/memory-manager-agent.prompt';

it('keeps no-op audit in Lilka task output rather than either provider', () => {
  expect(MEMORY_MANAGER_PROMPT_VERSION).toBe('dual-memory-v7-store-lifecycle');
  for (const prompt of [OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT, INVESTIGATIVE_MEMORY_CURATOR_SYSTEM_PROMPT]) {
    expect(prompt).toContain('Your curation activity is not source evidence');
    expect(prompt).toContain('A no-op must not create an investigative audit drawer or operational page');
    expect(prompt).toContain('Keep that audit in the Lilka task output');
    expect(prompt).toContain('Evaluate each provider independently');
    expect(prompt).toContain('Use exactly target.type as scopeType');
    expect(prompt).toContain('reread the server target and correct your call');
    expect(prompt).toContain('a genuine no-op remains valid');
    expect(prompt).toContain('supplying operation to list_operational_memory_tools');
    expect(prompt).toContain('Put every required provider field inside arguments');
    expect(prompt).toContain('supply sourceIds at the wrapper top level');
    expect(prompt).toContain('do not retry that unresolved operation or invent success');
    expect(prompt).toContain('storeLifecycle with source=lilka');
    expect(prompt).toContain('States unverified, write-started or missing');
  }
});
