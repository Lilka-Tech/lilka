import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { PortableAgencyCodec, PortableAgentCodec, PortableGuideCodec } from '@/server/lilka/harness/portable-resources/portable-resource.codecs';
import { PortableResourcePaths } from '@/server/lilka/harness/portable-resources/portable-resource.paths';

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

describe('portable configuration codecs', () => {
  it('round-trips one cohesive Lilka agent without machine credentials', () => {
    const value = {
      metadata: { id: 'release-manager', name: 'Release manager', description: 'Coordinates releases', 'lilka-schema': 1 as const, enabled: true },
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
        decisionModelRef: null,
        decisionMode: 'none',
        decisionPolicy: null,
      },
    };
    const markdown = PortableAgentCodec.serialize(value);
    expect(PortableAgentCodec.parse(markdown)).toEqual(value);
    expect(markdown).not.toContain('apiKey');
  });

  it('round-trips a branched agency and retains unresolved stable references', () => {
    const value = {
      metadata: { id: 'release', name: 'Release', description: 'Validated release', 'lilka-schema': 1 as const, version: 2 },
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
    expect(PortableAgencyCodec.parse(PortableAgencyCodec.serialize(value))).toEqual(value);
  });

  it('validates Guide audience, loading, and always-load membership independently of type', () => {
    const value = {
      metadata: {
        id: 'deploy',
        name: 'Deploy',
        description: '',
        'lilka-schema': 1 as const,
        loading: 'on-match' as const,
        audience: 'selected-agents' as const,
        'agent-ids': ['release-manager'],
        'always-load-for-agent-ids': ['release-manager'],
        'intent-matchers': ['deploy'],
        'path-matchers': [],
        'tool-matchers': [],
        enabled: true,
      },
      content: '# Deploy safely',
    };
    expect(PortableGuideCodec.parse(PortableGuideCodec.serialize(value))).toEqual(value);
  });

  it('keeps protocol and Lilka namespaces distinct', () => {
    expect(PortableResourcePaths.skill('Deploy-Service')).toBe('skills/deploy-service/skill.md');
    expect(PortableResourcePaths.agent('Release-Manager')).toBe('lilka-agents/release-manager/agent.md');
    expect(PortableResourcePaths.agency('Release')).toBe('agencies/release/agency.md');
    expect(() => PortableResourcePaths.guide('project-instructions', 'duplicate')).toThrow();
    expect(() => PortableResourcePaths.operationalMemory('investigative/private.md')).toThrow();
  });

  it('round-trips project Skill packages and observes direct filesystem edits', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-portable-config-'));
    roots.push(root);
    const store = new PortableConfigurationStore(new PortableFilesystem());
    await store.writeSkill(root, {
      id: 'Deploy',
      files: [
        { path: 'SKILL.md', content: '# Deploy' },
        { path: 'references/runbook.md', content: 'v1' },
      ],
    });
    await writeFile(join(root, 'skills/deploy/references/runbook.md'), 'v2');
    expect(await store.readSkill(root, 'deploy')).toEqual({
      id: 'deploy',
      files: [
        { path: 'references/runbook.md', content: 'v2' },
        { path: 'skill.md', content: '# Deploy' },
      ],
    });
  });

  it('rejects invalid agency topology before projection', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-portable-config-'));
    roots.push(root);
    const store = new PortableConfigurationStore(new PortableFilesystem());
    const document = PortableAgencyCodec.parse(
      `---\nid: broken\nname: Broken\ndescription: Broken graph\nlilka-schema: 1\nversion: 1\n---\n\n# Lilka workflow\n\n\`\`\`json lilka-agency-config\n{"entryStepId":"a","output":{"path":null,"format":"md"},"steps":[{"id":"a","name":"A","description":null,"kind":"normal","agentRef":null,"subAgencyRef":null,"parentId":null,"allowedNextStepIds":["missing"],"maxRetries":3}]}\n\`\`\`\n`,
    );
    expect(() => store.writeAgency(root, document)).toThrow('missing next step');
  });
});
