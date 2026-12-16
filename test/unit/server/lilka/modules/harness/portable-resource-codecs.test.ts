import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { PortableAgencyCodec, PortableAgentCodec } from '@/server/lilka/harness/portable-resources/portable-resource.codecs';
import { PortableResourcePaths } from '@/server/lilka/harness/portable-resources/portable-resource.paths';

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

describe('portable configuration codecs (minimalist YAML frontmatter + pure Markdown)', () => {
  it('round-trips one cohesive agent in YAML frontmatter + pure Markdown prompt with zero embedded JSON', () => {
    const value = {
      metadata: { id: 'release-manager', name: 'Release manager', description: 'Coordinates releases', enabled: true },
      systemPrompt: 'Require deployment evidence.',
      config: {
        backendRequirements: ['model:primary', 'acp:codex'],
        modelRequirements: ['model:primary'],
        skillRefs: ['skill:deploy'],
        mcpRefs: ['mcp:access-broker'],
        toolRefs: ['tool:deployment-status'],
        skillUseMode: 'discovery',
        mcpUseMode: 'selected',
        toolUseMode: 'selected',
        toolExecutionMode: 'require-approval',
        executionSequence: [{ kind: 'model', ref: 'model:primary' }],
        generation: { temperature: 0.2 },
      },
    };
    const markdown = PortableAgentCodec.serialize(value);
    expect(markdown).not.toContain('```json');
    expect(markdown).not.toContain('lilka-agent-config');
    expect(markdown).not.toContain('# System prompt');
    expect(markdown).not.toContain('# Lilka configuration');
    expect(markdown).not.toContain('apiKey');
    expect(markdown.endsWith('\n\nRequire deployment evidence.\n')).toBe(true);
    expect(PortableAgentCodec.parse(markdown)).toEqual(value);
  });

  it('parses DotAgents pack/slug tool references from both tools.allow and capabilities.tools.allow', () => {
    const topLevelTools = PortableAgentCodec.parse(`---
id: lilkagent-id
name: lilkagent
tools:
  allow:
    - workspace/read_project_file
    - git/git_quick_status
    - tool:builtin/web_fetch
---

Primary assistant.
`);
    expect(topLevelTools.config.toolRefs).toEqual(['workspace/read_project_file', 'git/git_quick_status', 'tool:builtin/web_fetch']);

    const capabilityTools = PortableAgentCodec.parse(`---
id: frontend-id
name: Frontend Engineer
capabilities:
  tools:
    allow:
      - workspace/summarize_text
      - git/git_quick_status
---

Build accessible UI.
`);
    expect(capabilityTools.config.toolRefs).toEqual(['workspace/summarize_text', 'git/git_quick_status']);
  });

  it('round-trips a branched agency with workflow in YAML frontmatter and description in Markdown body', () => {
    const value = {
      metadata: { id: 'release', name: 'Release', description: 'Validated release instructions.', version: 2 },
      config: {
        entryStepId: 'prepare',
        output: { path: 'out.md', format: 'md' },
        steps: [
          {
            id: 'prepare',
            name: 'Prepare',
            description: null,
            kind: 'normal',
            agentRef: 'agent:missing',
            subAgencyRef: null,
            parentId: null,
            allowedNextStepIds: ['verify'],
            maxRetries: 2,
          },
          {
            id: 'verify',
            name: 'Verify',
            description: null,
            kind: 'normal',
            agentRef: null,
            subAgencyRef: 'agency:qa',
            parentId: null,
            allowedNextStepIds: [],
            maxRetries: 3,
          },
        ],
      },
    };
    const markdown = PortableAgencyCodec.serialize(value);
    expect(markdown).not.toContain('```json');
    expect(markdown).not.toContain('lilka-agency-config');
    expect(markdown).not.toContain('# Lilka workflow');
    expect(markdown.endsWith('\n\nValidated release instructions.\n')).toBe(true);
    expect(PortableAgencyCodec.parse(markdown)).toEqual(value);
  });

  it('uses clean plural lowercase dotagents paths without lilka-agents or agency-tasks', () => {
    expect(PortableResourcePaths.skill('Deploy-Service')).toBe('skills/deploy-service/skill.md');
    expect(PortableResourcePaths.agent('Release-Manager')).toBe('agents/release-manager/agent.md');
    expect(PortableResourcePaths.agentConversation('Release-Manager', 'Kickoff-Chat')).toBe('agents/release-manager/conversations/kickoff-chat.md');
    expect(PortableResourcePaths.line('Release')).toBe('lines/release/line.md');
    expect(PortableResourcePaths.lineTask('Release', 'Ship-V2')).toBe('lines/release/tasks/ship-v2.md');
    expect(() => PortableResourcePaths.operationalMemory('investigative/private.md')).toThrow();
  });

  it('round-trips project Skill packages directly without .lilka-skill.json or lockfiles', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-portable-config-'));
    roots.push(root);
    const store = new PortableConfigurationStore(new PortableFilesystem());
    await store.writeSkill(root, {
      id: 'deploy',
      files: [
        { path: 'SKILL.md', content: '# Deploy' },
        { path: 'references/runbook.md', content: 'v1' },
      ],
      metadata: { name: 'Deploy', description: 'Ships safely' },
    });
    await writeFile(join(root, 'skills/deploy/references/runbook.md'), 'v2');
    const read = await store.readSkill(root, 'deploy');
    expect(read.id).toBe('deploy');
    expect(read.metadata).toEqual({ name: 'Deploy', description: 'Ships safely' });
    expect(read.files.map((f) => f.path)).toEqual(['references/runbook.md', 'skill.md']);
    expect(await readFile(join(root, 'skills/deploy/skill.md'), 'utf8')).toContain('name: Deploy');
    await expect(readFile(join(root, 'skills/deploy/.lilka-skill.json'), 'utf8')).rejects.toThrow();
  });

  it('rejects invalid agency topology before writing', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-portable-config-'));
    roots.push(root);
    const store = new PortableConfigurationStore(new PortableFilesystem());
    const document = PortableAgencyCodec.parse(
      `---\nid: broken\nname: Broken\nentry: a\nstations:\n  - id: a\n    name: A\n    next:\n      - missing\n---\n\nBroken graph\n`,
    );
    await expect(store.writeLine(root, document)).rejects.toThrow('missing next step');
  });
});
