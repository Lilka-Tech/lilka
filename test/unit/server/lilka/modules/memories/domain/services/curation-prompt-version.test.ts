import { expect, it } from 'bun:test';
import { curationPromptVersion } from '@/server/lilka/memories/domain/services/curation-prompt-version';

it('identifies exact task instructions without storing them in the version field', () => {
  const original = 'Curate the authorized batch. Preserve supported decisions.';
  expect(curationPromptVersion(original)).toMatch(/^curation-task-sha256:[a-f0-9]{64}$/);
  expect(curationPromptVersion(original)).toBe(curationPromptVersion(original));
  expect(curationPromptVersion(original + ' Include outcomes.')).not.toBe(curationPromptVersion(original));
  expect(curationPromptVersion(original)).not.toContain('Preserve supported decisions');
});
