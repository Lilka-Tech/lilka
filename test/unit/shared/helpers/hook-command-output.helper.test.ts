import { expect, it } from 'bun:test';
import { mergeHookContexts, parseHookCommandOutput } from '@/server/shared/helpers/hook-command-output.helper';

it('parses JSON additionalContext payloads', () => {
  expect(parseHookCommandOutput(JSON.stringify({ additionalContext: 'Project rules' }))).toBe('Project rules');
});

it('falls back to plain stdout text', () => {
  expect(parseHookCommandOutput('AGENTS.md contents')).toBe('AGENTS.md contents');
});

it('merges hook chunks with separators', () => {
  expect(mergeHookContexts(['alpha', '', 'beta'])).toBe('alpha\n\n---\n\nbeta');
});
