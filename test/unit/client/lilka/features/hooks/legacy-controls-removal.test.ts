import { expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { HARNESS_SECTIONS } from '@/client/lilka/features/projects/harness/harness.types';

const read = (path: string) => readFileSync(path, 'utf8');
const activeSurfaces = [
  'src/client/lilka/features/projects/harness/sections/HarnessBehaviorsContent.tsx',
  'src/client/lilka/features/projects/harness/sections/HarnessGeneralContent.tsx',
  'src/client/lilka/features/console/views/AgentsView/tabs/ConfigTab.tsx',
  'src/client/lilka/features/workshop/editors/agents/AgentRuntimeSection.tsx',
  'src/client/lilka/components/molecules/StreamingIndicator/StreamingIndicator.tsx',
  'src/client/lilka/components/molecules/AgentMsg/AgentMsg.tsx',
]
  .map(read)
  .join('\n');

it('replaces the legacy Behaviors route with Hooks', () => {
  expect(HARNESS_SECTIONS.some((section) => section.path === 'settings/hooks')).toBe(true);
  expect(HARNESS_SECTIONS.some((section) => section.path === 'settings/behaviors')).toBe(false);
});
it('removes runtime Behavior API reads from active UI surfaces', () => expect(activeSurfaces).not.toContain('systemBehaviorRouter'));
it('removes the dedicated RTK control', () => expect(activeSurfaces).not.toContain('useRtk'));
it('removes the dedicated memory injection control', () => expect(activeSurfaces).not.toContain('injectMemoryContext'));
it('removes session context configuration from the project surface', () => expect(activeSurfaces).not.toContain('SessionContextSection'));
it('removes cognitive strategy controls from the Agent surface', () => expect(activeSurfaces).not.toMatch(/executionStrategy|decisionModel|System 1|System 2/));
it('keeps Project lifecycle capability reachable through Hooks', () =>
  expect(read('src/client/lilka/features/projects/harness/sections/HarnessBehaviorsContent.tsx')).toContain('ScopedHookConfiguration'));
it('keeps Agent lifecycle capability reachable through Hooks', () =>
  expect(read('src/client/lilka/features/workshop/editors/agents/AgentEditorShell.tsx')).toContain('ScopedHookConfiguration'));
it('does not expose a hook-specific System 1 settings page or disabled-provider warning', () => {
  expect(HARNESS_SECTIONS.some((section) => section.path === 'settings/system-one')).toBe(false);
  expect(read('src/client/lilka/features/projects/harness/sections/HarnessBehaviorsContent.tsx')).not.toContain('systemOne');
});
