import { describe, expect, it } from 'bun:test';
import { CreateAcpProviderSchema } from '../../../../../src/server/lilka/acps/inbound/dtos/acp-provider.dto';
import { CreateAgentSchema } from '../../../../../src/server/lilka/agents/inbound/dtos/agent.dto';
import { CreateConversationSchema } from '../../../../../src/server/lilka/conversations/inbound/dtos/conversation.dto';
import { CreateModelSchema } from '../../../../../src/server/lilka/models/inbound/dtos/model.dto';
import { CreateProjectSchema } from '../../../../../src/server/lilka/projects/inbound/dtos/project.dto';
import { CreateProviderSchema } from '../../../../../src/server/lilka/providers/inbound/dtos/provider.dto';
import { SkillDto } from '../../../../../src/server/lilka/skills/domain/types/skill.types';
import { type SeedClient, seedQualitySmoke, seedSkillsViaApi } from './seed-api';
import { fixtureUuid, makeSkillsData, SKILL_PROFILES } from './skills-data';

describe('desktop deterministic data and normal-API seed contracts', () => {
  it('generates exact counts, ASCII bytes and reproducible manifests without personal data', () => {
    const first = makeSkillsData();
    const again = makeSkillsData();
    expect(first.manifest).toEqual(again.manifest);
    expect(first.skills).toEqual(again.skills);
    expect(first.skills).toHaveLength(10);
    expect(first.skills.flatMap((skill) => skill.files)).toHaveLength(100);
    expect(first.manifest.contentBytes).toBe(64_000);
    expect(first.manifest.contentCharacters).toBe(64_000);
    expect(makeSkillsData({ seed: 'different' }).manifest.sha256).not.toBe(first.manifest.sha256);
    expect(new Set(first.skills.flatMap((skill) => [skill.id, ...skill.files.map((file) => file.id)])).size).toBe(110);
    for (const skill of first.skills)
      expect(
        SkillDto.CreateInput.safeParse({ name: skill.name, description: skill.description, files: skill.files.map(({ path, content }) => ({ path, content })) })
          .success,
      ).toBe(true);
    expect(SKILL_PROFILES.representative).toEqual({ skillCount: 1028, totalFiles: 8056, contentCharacters: 45119058 });
  });

  it('rejects impossible sizes before allocation', () => {
    expect(() => makeSkillsData({ skillCount: -1 })).toThrow('INVALID_SIZE');
    expect(() => makeSkillsData({ skillCount: 11, totalFiles: 10 })).toThrow('INVALID_SIZE');
    expect(() => makeSkillsData({ contentCharacters: 100 })).toThrow('CONTENT_BUDGET_TOO_SMALL');
  });

  function captureClient() {
    const calls: Array<{ method: string; input: Record<string, unknown> }> = [];
    const mutation = (method: string, schema: { parse(value: unknown): unknown }) => ({
      async mutate(input: Record<string, unknown>) {
        schema.parse(input);
        calls.push({ method, input });
        return { id: fixtureUuid(method + calls.length) };
      },
    });
    const client: SeedClient = {
      projectRouter: { createProject: mutation('project', CreateProjectSchema) },
      providerRouter: { createProvider: mutation('provider', CreateProviderSchema) },
      modelRouter: { createModel: mutation('model', CreateModelSchema) },
      agentRouter: { createAgent: mutation('agent', CreateAgentSchema) },
      conversationRouter: { createConversation: mutation('conversation', CreateConversationSchema) },
      acpRouter: { createAcpProvider: mutation('acp', CreateAcpProviderSchema) },
      skillRouter: { createSkill: mutation('skill', SkillDto.MutationCreateSkillInput) },
    };
    return { calls, client };
  }

  it('seeds explicit HTTP and ACP agents with payloads accepted by actual DTO schemas', async () => {
    const { client, calls } = captureClient();
    const result = await seedQualitySmoke({
      client,
      workspace: '/tmp/fixture-workspace',
      modelFixture: { baseUrl: 'http://127.0.0.1:12345/v1' },
      acpFixture: { command: '/absolute/bun', args: ['/absolute/fixture.mjs'], envData: { FIXTURE_ONLY: '1' } },
    });
    expect(result.http.agentId).toBeDefined();
    expect(result.acp?.conversationId).toBeDefined();
    expect(calls.map((call) => call.method)).toEqual(['project', 'provider', 'model', 'agent', 'conversation', 'acp', 'agent', 'conversation']);
    const agents = calls.filter((call) => call.method === 'agent');
    expect(agents[0].input.executionSequence).toEqual([{ type: 'model', id: result.modelId }]);
    expect(agents[1].input.executionSequence).toEqual([{ type: 'acp', id: fixtureUuid('acp6') }]);
    expect(agents.every((call) => call.input.scopeProjectId === result.projectId && call.input.injectUserMemory === false)).toBe(true);
  });

  it('rejects external fixture URLs before making any mutation', async () => {
    const { client, calls } = captureClient();
    await expect(seedQualitySmoke({ client, workspace: '/tmp/root', modelFixture: { baseUrl: 'https://example.invalid/v1' } })).rejects.toThrow('LOOPBACK');
    expect(calls).toHaveLength(0);
  });

  it('passes skill files through the API and returns server-assigned IDs', async () => {
    const { client, calls } = captureClient();
    const { skills } = makeSkillsData({ skillCount: 2, totalFiles: 3, contentCharacters: 2000 });
    const ids = await seedSkillsViaApi({ client, projectId: fixtureUuid('project'), skills });
    expect(calls).toHaveLength(2);
    expect(ids).toEqual([fixtureUuid('skill1'), fixtureUuid('skill2')]);
    expect(ids[0]).not.toBe(skills[0].id);
  });
});
