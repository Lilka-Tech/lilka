import { expect, test } from 'bun:test';
import { buildScriptSkillFiles, type ScriptSkillDraft } from '@/client/lilka/features/console/views/SkillsView/script-skill-draft';

const draft: ScriptSkillDraft = {
  enabled: true,
  name: 'marker',
  runtime: 'sh',
  arguments: 'message',
  effects: 'Prints a QA marker only.',
  content: 'printf "%s\\n" "$1"',
};
test('creates a manifest and matching entrypoint together without manual JSON', () => {
  const files = buildScriptSkillFiles(draft, 'QA marker', 'Inert QA skill');
  const manifest = JSON.parse(files[0]!.content);
  expect(manifest.scripts[0].entrypoint).toBe(files[1]!.path);
  expect(manifest.scripts[0].arguments).toEqual([{ name: 'message', type: 'string', required: true, description: 'message' }]);
  expect(buildScriptSkillFiles({ ...draft, enabled: false }, 'QA marker', 'Inert QA skill')).toEqual([]);
});
test('rejects traversal, unsupported runtimes, duplicate arguments and undocumented effects', () => {
  for (const invalid of [{ name: '../escape' }, { runtime: 'unknown' }, { arguments: 'a,a' }, { effects: '' }, { content: '' }]) {
    expect(() => buildScriptSkillFiles({ ...draft, ...invalid } as ScriptSkillDraft, 'QA marker', 'Inert QA skill')).toThrow();
  }
});
