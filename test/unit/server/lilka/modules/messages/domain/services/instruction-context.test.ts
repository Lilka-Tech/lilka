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

it('does not equate discovery or ACP-owned tools with no access or volunteer the environment', () => {
  const block = lilkaExecutionInstructionBlock({ agentName: 'ACP', hasWorkspace: true, toolMode: 'progressive', mcpMode: 'progressive' });
  expect(block.content).toContain('available through discovery; no resources loaded yet');
  expect(block.content).toContain('An ACP provider may also supply its own tools independently');
  expect(block.content).toContain('Do not describe the environment');
});
