import { ManifestScriptSchema } from '@/server/lilka/skills/domain/types/skill.types';

export type ScriptSkillDraft = { enabled: boolean; name: string; runtime: 'sh' | 'python' | 'javascript'; arguments: string; effects: string; content: string };
export function buildScriptSkillFiles(draft: ScriptSkillDraft, name: string, description: string): Array<{ path: string; content: string }> {
  if (!draft.enabled) return [];
  if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(draft.name)) throw new Error('Use a script name containing letters, numbers, underscores or hyphens.');
  if (!draft.effects.trim() || !draft.content.trim()) throw new Error('Describe script effects and provide its source code.');
  const extension = { sh: 'sh', python: 'py', javascript: 'js' }[draft.runtime];
  if (!extension) throw new Error('Unsupported script runtime.');
  const argumentsList = draft.arguments
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (new Set(argumentsList).size !== argumentsList.length || argumentsList.some((value) => !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(value)))
    throw new Error('Argument names must be unique identifiers, separated by commas.');
  const entrypoint = `scripts/${draft.name}.${extension}`;
  const script = ManifestScriptSchema.parse({
    name: draft.name,
    description: draft.effects.trim(),
    entrypoint,
    arguments: argumentsList.map((argument) => ({ name: argument, type: 'string', required: true, description: argument })),
  });
  return [
    { path: 'manifest.json', content: JSON.stringify({ name, description, scripts: [script] }, null, 2) },
    { path: entrypoint, content: draft.content },
  ];
}
