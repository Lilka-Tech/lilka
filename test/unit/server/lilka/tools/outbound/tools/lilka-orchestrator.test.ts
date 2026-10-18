import { describe, expect, it, mock } from 'bun:test';
import { LilkaToolsOrchestrator } from '@/server/lilka/tools/outbound/tools/lilka-orchestrator';

function buildOrchestrator() {
  const toolGroups = {
    remoteAdministrationTools: { registerAll: mock(() => {}) },
    agentMigrationTools: { registerAll: mock(() => {}) },
    agencyTools: { registerAll: mock(() => {}) },
    conversationProcessingTools: { registerAll: mock(() => {}) },
    agentTools: { registerAll: mock(() => {}) },
    modelTools: { registerAll: mock(() => {}) },
    projectTools: { registerAll: mock(() => {}) },
    stepTools: { registerAll: mock(() => {}) },
    commandTools: { registerAll: mock(() => {}) },
    skillTools: { registerAll: mock(() => {}) },
    mcpTools: { registerAll: mock(() => {}) },
    acpProviderTools: { registerAll: mock(() => {}) },
    memoryTools: { registerAll: mock(() => {}) },
    memoryEngineTools: { registerAll: mock(() => {}) },
    notificationTools: { registerAll: mock(() => {}) },
    triggerTools: { registerAll: mock(() => {}) },
    scheduleTools: { registerAll: mock(() => {}) },
    taskTools: { registerAll: mock(() => {}) },
    conversationTools: { registerAll: mock(() => {}) },
    improvementTools: { registerAll: mock(() => {}) },
    knowledgeLabTools: { registerAll: mock(() => {}) },
    validationTools: { registerAll: mock(() => {}) },
    hookTools: { registerAll: mock(() => {}) },
    harnessTools: { registerAll: mock(() => {}) },
    agencyVersionTools: { registerAll: mock(() => {}) },
    userHookTools: { registerAll: mock(() => {}) },
  };

  const orchestrator = new LilkaToolsOrchestrator(
    toolGroups.remoteAdministrationTools as any,
    toolGroups.agencyTools as any,
    toolGroups.conversationProcessingTools as any,
    toolGroups.agentMigrationTools as any,
    toolGroups.agentTools as any,
    toolGroups.modelTools as any,
    toolGroups.projectTools as any,
    toolGroups.stepTools as any,
    toolGroups.commandTools as any,
    toolGroups.skillTools as any,
    toolGroups.mcpTools as any,
    toolGroups.acpProviderTools as any,
    toolGroups.memoryTools as any,
    toolGroups.memoryEngineTools as any,
    toolGroups.notificationTools as any,
    toolGroups.triggerTools as any,
    toolGroups.scheduleTools as any,
    toolGroups.taskTools as any,
    toolGroups.conversationTools as any,
    toolGroups.improvementTools as any,
    toolGroups.knowledgeLabTools as any,
    toolGroups.validationTools as any,
    toolGroups.hookTools as any,
    toolGroups.harnessTools as any,
    toolGroups.agencyVersionTools as any,
    toolGroups.userHookTools as any,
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
