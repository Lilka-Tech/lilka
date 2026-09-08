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
