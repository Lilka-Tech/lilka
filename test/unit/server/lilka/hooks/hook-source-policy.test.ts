import { expect, it } from 'bun:test';
import { useFileHookSource } from '@/server/lilka/hooks/application/runtime/hook-source-policy';

it('prefers .agents by default and honors an explicit opt-out', () => {
  expect(useFileHookSource({})).toBe(true);
  expect(useFileHookSource({ LILKA_HOOKS_FILE_SOURCE: 'true' })).toBe(true);
  expect(useFileHookSource({ LILKA_HOOKS_FILE_SOURCE: 'false' })).toBe(false);
});
