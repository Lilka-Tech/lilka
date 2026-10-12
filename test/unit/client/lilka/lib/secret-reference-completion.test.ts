import { expect, it } from 'bun:test';
import {
  applySecretReferenceCompletion,
  detectSecretReferenceCompletion,
  filterSecretNameSuggestions,
} from '@/client/lilka/lib/secret-reference-completion';

it('detects env and tool secret triggers before the cursor', () => {
  expect(detectSecretReferenceCompletion('curl -H "Bearer ${OPEN')).toEqual({
    mode: 'env',
    query: 'OPEN',
    startIndex: 16,
  });
  expect(detectSecretReferenceCompletion('Authorization: ${{secrets.api')).toEqual({
    mode: 'tool',
    query: 'api',
    startIndex: 15,
  });
});

it('filters and applies secret name completions', () => {
  expect(filterSecretNameSuggestions(['OpenAI Key', 'DB_URL'], 'open')).toEqual(['OpenAI Key']);
  const applied = applySecretReferenceCompletion('token=${}', 8, { mode: 'env', query: '', startIndex: 6 }, 'OpenAI Key');
  expect(applied).toEqual({ value: 'token=${OpenAI Key}', cursor: 19 });
});
