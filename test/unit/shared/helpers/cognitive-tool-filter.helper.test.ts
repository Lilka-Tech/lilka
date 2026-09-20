import { expect, test } from 'bun:test';
import {
  filterToolRecord,
  isToolNameAllowedByFilter,
  parseToolFilterFromPrompts,
  parseToolNameList,
} from '@/server/shared/helpers/cognitive-tool-filter.helper';

test('parseToolNameList splits comma and newline separated names', () => {
  expect(parseToolNameList('run_shell, read_file\nwrite_file')).toEqual(['run_shell', 'read_file', 'write_file']);
});

test('tool filter denies and allowlists project tools', () => {
  const filter = parseToolFilterFromPrompts({ deniedToolNames: 'run_shell', allowedToolNames: 'read_file, write_file' });
  expect(isToolNameAllowedByFilter('run_shell', filter)).toBe(false);
  expect(isToolNameAllowedByFilter('read_file', filter)).toBe(true);
  expect(isToolNameAllowedByFilter('search_tools', filter)).toBe(false);
});

test('filterToolRecord removes denied tools from tool set', () => {
  const filtered = filterToolRecord(
    { read_file: { description: 'read' }, run_shell: { description: 'shell' } },
    { version: 1, controller: 'generative', routes: {}, toolFilter: { denied: ['run_shell'], allowed: [] } },
  );
  expect(Object.keys(filtered)).toEqual(['read_file']);
});
