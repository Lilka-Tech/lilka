import { describe, expect, it } from 'bun:test';
import {
  lilkaExecutionInstructionBlock,
  memoryInstructionBlocks,
  projectInstructionsInstructionBlock,
} from '@/server/lilka/messages/domain/services/instruction-context';

describe('Lilka instruction context', () => {
  it('describes only effective capabilities and keeps project metadata free of internal ids and paths', () => {
    const block = lilkaExecutionInstructionBlock({
      agentName: 'Builder',
      project: { name: 'Lilka', description: 'Local agent workspace' },
      hasWorkspace: true,
      toolNames: ['write_file', 'read_file', 'write_file'],
      toolMode: 'progressive',
      skillNames: [],
      skillMode: 'none',
      mcpNames: ['github'],
      mcpMode: 'progressive',
      hasKnowledge: true,
      hasUserMemory: true,
      hasProjectMemory: true,
    });

    expect(block.source).toBe('lilka:execution');
    expect(block.content).toContain('You are Builder running inside Lilka');
    expect(block.content).toContain('Active project name (exact): "Lilka". Project description: "Local agent workspace".');
    expect(block.content).toContain('Tools (discovery): read_file, write_file');
    expect(block.content).toContain('MCP servers (discovery): github');
    expect(block.content).not.toContain('/Users/');
  });

  it('delimits the complete project name separately from its description', () => {
    const name = 'Review 21 A';
    const block = lilkaExecutionInstructionBlock({
      agentName: '',
      project: { name, description: 'B is a separate project' },
      hasWorkspace: false,
    });
    expect(block.content).toContain(`Active project name (exact): ${JSON.stringify(name)}.`);
    expect(block.content).toContain('Project description: "B is a separate project".');
    expect(block.content).toContain('Tools (none): none');
    const escaped = lilkaExecutionInstructionBlock({
      agentName: '',
      project: { name: 'Project "A"\nsecond line' },
      hasWorkspace: false,
    });
    expect(escaped.content).toContain(`Active project name (exact): ${JSON.stringify('Project "A"\nsecond line')}.`);
  });

  it('keeps USER and PROJECT memory in separate, provenance-labelled blocks', () => {
    const blocks = memoryInstructionBlocks({
      userMemory: {
        scopeType: 'user',
        scopeId: 'private-id',
        entries: [{ id: 'u1', title: 'Preference', content: 'Concise.' }],
      },
      projectMemory: {
        scopeType: 'project',
        scopeId: 'project-id',
        entries: [{ id: 'p1', title: 'Rule', content: 'Run bounded tests.' }],
      },
    });
    const serialized = JSON.stringify(blocks);

    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({
      source: 'memory:user',
      private: true,
      content: expect.stringContaining('USER memory'),
    });
    expect(blocks[1]).toMatchObject({
      source: 'memory:project',
      content: expect.stringContaining('PROJECT memory'),
    });
    expect(blocks[1].private).toBeUndefined();
    expect(serialized.includes('project-id')).toBe(false);
    expect(serialized.includes('private-id')).toBe(false);
  });

  it('treats portable agents.md as typed project instructions without merging it into the agent system prompt', () => {
    const block = projectInstructionsInstructionBlock('Run the focused checks before finishing.');

    expect(block).toEqual({
      source: 'project-instructions',
      content: [
        'Session and project instructions loaded by Lilka (from agents.md, active lifecycle hooks, or parent session context).',
        'Follow these instructions for work in this session. More specific instructions override broader ones.',
        'Run the focused checks before finishing.',
      ].join('\n'),
    });
    expect(projectInstructionsInstructionBlock('   ')).toBeNull();
  });
});

it('includes ACP provider note only for ACP providers and omits it for native providers', () => {
  const acpBlock = lilkaExecutionInstructionBlock({
    agentName: 'ACP',
    hasWorkspace: true,
    toolMode: 'progressive',
    mcpMode: 'progressive',
    isAcpProvider: true,
  });
  expect(acpBlock.content).toContain('available through discovery; no resources loaded yet');
  expect(acpBlock.content).toContain('An ACP provider may also supply its own tools independently');
  expect(acpBlock.content).toContain('Do not describe the environment');

  const acpByCaps = lilkaExecutionInstructionBlock({
    agentName: 'ACP',
    hasWorkspace: true,
    nativeCapabilities: [],
  });
  expect(acpByCaps.content).toContain('An ACP provider may also supply its own tools independently');

  const nativeBlock = lilkaExecutionInstructionBlock({
    agentName: 'lilkagent',
    hasWorkspace: true,
    toolMode: 'progressive',
    mcpMode: 'progressive',
    isAcpProvider: false,
  });
  expect(nativeBlock.content).toContain('Discovery mode means resources can be discovered before use; it does not mean no access.');
  expect(nativeBlock.content).not.toContain('An ACP provider may also supply its own tools independently');
});

describe('strict visibility and operational hint filtering', () => {
  it('renders discoverableToolGroups as verbatim group:<slug> tokens and ignores display names with spaces', () => {
    const block = lilkaExecutionInstructionBlock({
      agentName: 'Builder',
      hasWorkspace: true,
      toolMode: 'progressive',
      toolNames: ['list_tools', 'search_tools', 'execute_tools'],
      discoverableToolGroups: ['filesystem', 'harness-control', 'Git Workspace', 'code'],
      permittedToolNames: ['file_read', 'grep_search'],
    });
    expect(block.content).toContain(
      'Discoverable tool groups (pass slug to list_tools({ group }) or group:<slug> to search_tools): group:code, group:filesystem, group:harness-control',
    );
    expect(block.content).not.toContain('Git Workspace');
  });

  it('references list_tools, search_tools, and execute_tools (single + code_mode) while omitting unpermitted orchestration tools', () => {
    const block = lilkaExecutionInstructionBlock({
      agentName: 'ReadOnlyReviewer',
      hasWorkspace: true,
      toolMode: 'progressive',
      toolNames: ['list_tools', 'search_tools', 'execute_tools'],
      discoverableToolGroups: ['filesystem'],
      permittedToolNames: ['file_read', 'file_list'],
      mcpNames: ['github'],
      mcpMode: 'progressive',
    });
    expect(block.content).toContain('list_tools({})');
    expect(block.content).toContain('list_tools({ group, format: "typescript" })');
    expect(block.content).toContain('search_tools({ query, format: "typescript" })');
    expect(block.content).toContain(
      'Permitted tools (execute via execute_tools; inspect signatures with search_tools({ names: [...] })): file_list, file_read',
    );
    expect(block.content).toContain('names: [...]');
    expect(block.content).toContain('execute_tools({ name, args })');
    expect(block.content).toContain('execute_tools({ code_mode: true, code })');
    expect(block.content).toContain('await tools.<name>(args)');
    expect(block.content).toContain('browse or search them with list_tools/search_tools and run them with execute_tools.');
    expect(block.content).not.toContain('execute_tool(');
    expect(block.content).not.toContain('send_task');
    expect(block.content).not.toContain('create_task');
    expect(block.content).not.toContain('wait_for_task');
    expect(block.content).not.toContain('spawn_subagent');
  });

  it('omits inline permitted tool listing when an agent has more than 20 discoverable tools', () => {
    const manyTools = Array.from({ length: 21 }, (_, idx) => `tool_${String(idx).padStart(2, '0')}`);
    const block = lilkaExecutionInstructionBlock({
      agentName: 'lilkagent',
      hasWorkspace: true,
      toolMode: 'progressive',
      toolNames: ['list_tools', 'search_tools', 'execute_tools'],
      discoverableToolGroups: ['filesystem'],
      permittedToolNames: manyTools,
    });
    expect(block.content).not.toContain('Permitted tools (execute via execute_tools');
    expect(block.content).not.toContain('tool_00');
  });

  it('instructs calling send_task directly (never via execute_tools) ONLY on Line work stations', () => {
    const stationBlock = lilkaExecutionInstructionBlock({
      agentName: 'Implementer',
      hasWorkspace: true,
      toolMode: 'progressive',
      toolNames: ['list_tools', 'search_tools', 'execute_tools', 'send_task'],
      permittedToolNames: ['file_read', 'file_write'],
      isLineWorkStation: true,
    });
    expect(stationBlock.content).toContain('execute_tools({ code_mode: true, code })');
    expect(stationBlock.content).toContain('call send_task directly (never via execute_tools)');
    expect(stationBlock.content).not.toContain('wait_for_task');
    expect(stationBlock.content).not.toContain('spawn_subagent');
  });

  it('mentions only the exact orchestration and subagent tools permitted at the current depth', () => {
    const rootBlock = lilkaExecutionInstructionBlock({
      agentName: 'lilkagent',
      hasWorkspace: true,
      toolMode: 'progressive',
      toolNames: ['list_tools', 'search_tools', 'execute_tools'],
      discoverableToolGroups: ['filesystem', 'harness-control'],
      permittedToolNames: ['file_read', 'create_task', 'wait_for_task', 'spawn_subagent_team'],
      isLineWorkStation: false,
    });
    expect(rootBlock.content).toContain('call create_task/wait_for_task/spawn_subagent_team via single-call execute_tools({ name, args }) outside code_mode');
    expect(rootBlock.content).not.toContain('send_task');
    expect(rootBlock.content).not.toMatch(/\bspawn_subagent\b/);
  });

  it('injects the complete sorted JSON array of discoverable tool names in tool_names mode even with >20 tools', () => {
    const manyTools = Array.from({ length: 25 }, (_, idx) => `tool_${String(24 - idx).padStart(2, '0')}`);
    const block = lilkaExecutionInstructionBlock({
      agentName: 'lilkagent',
      hasWorkspace: true,
      toolMode: 'tool_names',
      toolNames: ['list_tools', 'search_tools', 'execute_tools', 'send_task'],
      discoverableToolGroups: ['filesystem', 'harness-control'],
      permittedToolNames: [...manyTools, 'list_tools', 'search_tools', 'execute_tools', 'execute_tool', 'send_task', 'create_task'],
      isLineWorkStation: true,
    });

    const expectedSorted = [...manyTools, 'create_task'].sort((left, right) => left.localeCompare(right));
    expect(block.content).toContain('Tools (tool-names discovery): execute_tools, list_tools, search_tools, send_task');
    expect(block.content).toContain(
      'Discoverable tool groups (pass slug to list_tools({ group }) or group:<slug> to search_tools): group:filesystem, group:harness-control',
    );
    expect(block.content).toContain(
      `Available tool names (inspect description and parameters via search_tools({ names: [...] }) before calling with execute_tools): ${JSON.stringify(expectedSorted)}`,
    );
    expect(block.content).toContain(
      'Tool-names discovery is active: before calling any tool whose parameters you have not inspected yet, call search_tools({ names: ["tool_a", "tool_b"], format: "typescript" }) (or list_tools({ group, format: "typescript" })) to read its description and parameters.',
    );
    expect(block.content).toContain('call send_task directly (never via execute_tools)');
    expect(block.content).toContain('call create_task via single-call execute_tools({ name, args }) outside code_mode');
    expect(block.content).not.toContain('Permitted tools (execute via execute_tools');
    expect(block.content).not.toContain('wait_for_task');
    expect(block.content).not.toContain('spawn_subagent');
    expect(block.content).not.toContain('inputSchema');
    expect(block.content).not.toContain('properties');
  });

  it('renders discovery fallback in tool_names mode when no direct proxy names are supplied', () => {
    const block = lilkaExecutionInstructionBlock({
      agentName: 'lilkagent',
      hasWorkspace: true,
      toolMode: 'tool_names',
    });
    expect(block.content).toContain('Tools (tool-names discovery): available through discovery; no resources loaded yet');
    expect(block.content).not.toContain('Available tool names (inspect description');
  });

  it('adds the Line-workflow recency anchor in tool_names mode only outside Line work stations when list_lines and create_task are permitted', () => {
    const expectedAnchor =
      'For any non-trivial or multi-requirement task, call list_lines first and delegate immediately via create_task (e.g. delivery-and-verify) with the complete verbatim requirements instead of editing files directly.';

    const rootBlock = lilkaExecutionInstructionBlock({
      agentName: 'lilkagent',
      hasWorkspace: true,
      toolMode: 'tool_names',
      toolNames: ['list_tools', 'search_tools', 'execute_tools'],
      permittedToolNames: ['file_read', 'file_write', 'list_lines', 'create_task'],
      isLineWorkStation: false,
    });
    expect(rootBlock.content).toContain(expectedAnchor);
    expect(rootBlock.content.toLowerCase()).not.toMatch(/\bagenc(?:y|ies)\b/);

    const stationBlock = lilkaExecutionInstructionBlock({
      agentName: 'Executor',
      hasWorkspace: true,
      toolMode: 'tool_names',
      toolNames: ['list_tools', 'search_tools', 'execute_tools', 'send_task'],
      permittedToolNames: ['file_read', 'file_write', 'list_lines', 'create_task'],
      isLineWorkStation: true,
    });
    expect(stationBlock.content).not.toContain(expectedAnchor);

    const missingCreateTaskBlock = lilkaExecutionInstructionBlock({
      agentName: 'lilkagent',
      hasWorkspace: true,
      toolMode: 'tool_names',
      toolNames: ['list_tools', 'search_tools', 'execute_tools'],
      permittedToolNames: ['file_read', 'list_lines'],
      isLineWorkStation: false,
    });
    expect(missingCreateTaskBlock.content).not.toContain(expectedAnchor);

    const progressiveBlock = lilkaExecutionInstructionBlock({
      agentName: 'lilkagent',
      hasWorkspace: true,
      toolMode: 'progressive',
      toolNames: ['list_tools', 'search_tools', 'execute_tools'],
      permittedToolNames: ['file_read', 'list_lines', 'create_task'],
      isLineWorkStation: false,
    });
    expect(progressiveBlock.content).not.toContain(expectedAnchor);
  });
});
