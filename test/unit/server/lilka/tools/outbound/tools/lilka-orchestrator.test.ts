import { describe, expect, it, mock } from 'bun:test';
import { LilkaToolsOrchestrator } from '@/server/lilka/tools/outbound/tools/lilka-orchestrator';

function buildOrchestrator() {
  const toolGroups = {
  };

  const orchestrator = new LilkaToolsOrchestrator(
  );

  return { orchestrator, toolGroups };
}

describe('LilkaToolsOrchestrator', () => {
  it('calls registerAll exactly once on every workspace tool group', () => {
    const { orchestrator, toolGroups } = buildOrchestrator();

    orchestrator.registerAll();

    for (const group of Object.values(toolGroups)) {
      expect(group.registerAll).toHaveBeenCalledTimes(1);
    }
  });
});
