import { AcpOrchestrationActionProvider } from './acp-orchestration-action-provider';
import { CapabilityActionProvider } from './capability-action-provider';
import { FilesystemActionProvider } from './filesystem-action-provider';
import { McpActionProvider } from './mcp-action-provider';
import type { ActionSurfacePluginDescriptor } from './action-surface-plugin.types';
import { SkillsActionProvider } from './skills-action-provider';

type PluginRegistry = { register(descriptor: ActionSurfacePluginDescriptor): void };

export function registerNativePlugins(registry: PluginRegistry): void {
  registry.register({
    id: 'tools',
    displayName: 'Tools',
    description: 'Domain tool discovery and execution',
    kind: 'native',
    defaultEnabled: true,
    factory: () => new CapabilityActionProvider(),
  });
  registry.register({
    id: 'mcp',
    displayName: 'MCP',
    description: 'Remote MCP server tools',
    kind: 'native',
    defaultEnabled: true,
    factory: () => new McpActionProvider(),
  });
  registry.register({
    id: 'skills',
    displayName: 'Skills',
    description: 'Attached skill scripts and resources',
    kind: 'native',
    defaultEnabled: true,
    factory: (options) => new SkillsActionProvider(options.attachedSkills),
  });
  registry.register({
    id: 'filesystem',
    displayName: 'Filesystem',
    description: 'Workspace file and directory operations',
    kind: 'native',
    defaultEnabled: true,
    factory: (options) => (options.workspaceRoot ? new FilesystemActionProvider(options.workspaceRoot) : undefined),
  });
  registry.register({
    id: 'orchestration',
    displayName: 'Orchestration',
    description: 'Authorized agency routes and task collaboration',
    kind: 'native',
    defaultEnabled: false,
    factory: (options) => (options.orchestrationSession ? new AcpOrchestrationActionProvider(options.orchestrationSession) : undefined),
  });
}
