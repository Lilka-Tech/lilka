import { describe, expect, it } from 'bun:test';
import { formatPromptFileReplacement, getTrailingPromptTrigger } from '@/client/lilka/components/molecules/PromptAssist/PromptAssist';

describe('PromptAssist file replacements', () => {
  it('does not expose the removed double-slash skill picker', () => {
    expect(getTrailingPromptTrigger('//')).toBeNull();
    expect(getTrailingPromptTrigger('//imagegen')).toBeNull();
    expect(getTrailingPromptTrigger('/help')?.kind).toBe('command');
    expect(getTrailingPromptTrigger('@src')?.kind).toBe('file');
  });

  it('offers slash commands only at the logical start of the message', () => {
    expect(getTrailingPromptTrigger('   /deploy')).toMatchObject({ kind: 'command', query: 'deploy' });
    expect(getTrailingPromptTrigger('faça /deploy')).toBeNull();
    expect(getTrailingPromptTrigger('https://example.com/')).toBeNull();
  });

  it('keeps directory mentions open for navigation', () => {
    expect(formatPromptFileReplacement('src', true)).toBe('@src/');
    expect(formatPromptFileReplacement('src/client', true)).toBe('@src/client/');
  });

  it('finishes file mentions with a space', () => {
    expect(formatPromptFileReplacement('src/index.ts')).toBe('@src/index.ts ');
    expect(formatPromptFileReplacement('docs/my file.md')).toBe('@"docs/my file.md" ');
  });
});
