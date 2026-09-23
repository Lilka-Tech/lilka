import { expect, it } from 'bun:test';
import { buildSkillPublicationContent } from '@/client/lilka/features/console/views/MarketView/marketplace-publication-artifacts';

it('packages every skill file and full script manifest with the chosen version, without changing local files', () => {
  const files = [
    { path: 'SKILL.md', content: 'Use the script and reference.' },
    {
      path: 'manifest.json',
      content: JSON.stringify({
        version: '1.0.0',
        scripts: [{ name: 'check', description: 'Check the input', entrypoint: 'scripts/check.sh', arguments: [{ name: 'file', description: 'Input file' }] }],
      }),
    },
    { path: 'scripts/check.sh', content: '#!/bin/sh\nprintf "%s" "$1"' },
    { path: 'references/guide.md', content: 'Reference marker' },
  ];
  const before = JSON.stringify(files);
  const result = buildSkillPublicationContent(files, '2.0.0');
  expect(JSON.stringify(files)).toBe(before);
  expect(result.files).toHaveLength(4);
  expect(result.files.find((file) => file.path === 'scripts/check.sh')?.content).toBe(files[2].content);
  expect(result.files.find((file) => file.path === 'references/guide.md')?.content).toBe(files[3].content);
  expect(JSON.parse(result.files[1].content)).toEqual({ ...JSON.parse(files[1].content), version: '2.0.0' });
  expect(result.scripts).toEqual([{ name: 'check', description: 'Check the input', args: { file: 'Input file' } }]);
});

it('preserves a prompt-only skill and rejects incomplete or unsafe packages', () => {
  const file = { path: 'SKILL.md', content: 'Plain instructions' };
  expect(buildSkillPublicationContent([file], '1.0.0')).toEqual({ files: [file], scripts: [] });
  for (const files of [
    [],
    [file, file],
    [{ path: '../private', content: 'private' }],
    [{ path: '/private', content: 'private' }],
    [{ path: 'manifest.json', content: '{invalid' }],
    [{ path: 'manifest.json', content: JSON.stringify({ scripts: [{ name: 'check', entrypoint: 'missing.sh' }] }) }],
  ]) {
    expect(() => buildSkillPublicationContent(files, '1.0.0')).toThrow();
  }
});

it('exports portable agent settings without local backend credentials, IDs, or runtime state', async () => {
  const { buildAgentPublication } = await import('@/client/lilka/features/console/views/MarketView/marketplace-publication-artifacts');
  const { createSystemOneGraphPreset } = await import('@/server/lilka/messages/domain/services/system-one-graph-preset');
  const result = buildAgentPublication(
    {
      id: 'local-agent',
      name: 'Writer',
      description: 'Custom',
      systemPrompt: 'Preserve my words.',
      acpEnv: 'SECRET=x',
      executionSequence: [{ id: 'local-backend' }],
      decisionGraph: createSystemOneGraphPreset(),
      toolCallPermissions: [{ kind: 'tool', toolId: 'local-tool' }],
    },
    [{ id: 'local-tool', name: 'math' }],
  );
  expect(result.systemPrompt).toBe('Preserve my words.');
  expect(result.toolRefs).toEqual(['math']);
  expect(result.decisionGraph).toEqual(createSystemOneGraphPreset());
  expect(result.modelPolicy.requirements.interactionKind).toBe('choice');
  const withEngine = buildAgentPublication(
    { name: 'Writer', decisionGraph: createSystemOneGraphPreset() },
    [],
    { name: 'Engine compartilhada', description: 'Escolhe e repete', revision: 3 },
  );
  expect(withEngine.decisionEngine).toEqual({ name: 'Engine compartilhada', description: 'Escolhe e repete', revision: 3 });
  expect(JSON.stringify(result)).not.toMatch(/SECRET|local-agent|local-backend|local-tool/);
  const graphWithLocalHint = createSystemOneGraphPreset();
  graphWithLocalHint.nodes = graphWithLocalHint.nodes.map((node) => (node.kind === 'tool' ? { ...node, toolId: 'local-tool' } : node));
  const normalized = buildAgentPublication({ name: 'Portable', decisionGraph: graphWithLocalHint }, []);
  expect(JSON.stringify(normalized.decisionGraph)).not.toContain('local-tool');
  expect(() => buildAgentPublication({ toolCallPermissions: [{ kind: 'mcp', mcpId: 'private' }] }, [])).toThrow();
  expect(() => buildAgentPublication({ toolCallPermissions: [{ kind: 'tool', toolId: 'gone' }] }, [])).toThrow();
});

it('exports explicit agency graph and refuses broken references without silently flattening it', async () => {
  const { buildAgencyPublication } = await import('@/client/lilka/features/console/views/MarketView/marketplace-publication-artifacts');
  const steps = [
    { id: 's1', name: 'Write', agentId: 'a1', allowedNextStepIds: ['s2'] },
    { id: 's2', name: 'Done', stepKind: 'final' },
  ];
  const result = buildAgencyPublication({ name: 'Workflow', entryStepId: 's1' }, steps, [{ id: 'a1', name: 'Writer' }]);
  expect(result.entryStepRef).toBe('Write');
  expect(result.steps[0]).toMatchObject({ agentRef: 'Writer', nextStepRefs: ['Done'] });
  expect(JSON.stringify(result)).not.toMatch(/s1|s2|a1/);
  expect(() => buildAgencyPublication({ entryStepId: 'missing' }, steps, [])).toThrow();
  expect(() =>
    buildAgencyPublication(
      {},
      [
        { name: 'A', id: 'a' },
        { name: 'A', id: 'b' },
      ],
      [],
    ),
  ).toThrow();
});

it('serializes the same skill identically regardless of filesystem traversal order', () => {
  const files = [
    { path: 'z/reference.md', content: 'Reference' },
    { path: 'SKILL.md', content: 'Prompt' },
    { path: 'manifest.json', content: '{"scripts":[]}' },
  ];
  const original = structuredClone(files);
  expect(JSON.stringify(buildSkillPublicationContent(files, '1.0.0'))).toBe(JSON.stringify(buildSkillPublicationContent([...files].reverse(), '1.0.0')));
  expect(files).toEqual(original);
});
