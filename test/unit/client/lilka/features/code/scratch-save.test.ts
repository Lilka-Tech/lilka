import { expect, it } from 'bun:test';
import { getScratchDocument, registerScratchDocument, scratchSavePath, updateScratchDocument } from '@/client/lilka/features/code/utils/scratchDocuments';

it('keeps scratch edits in memory when tabs remount or Save As is cancelled', () => {
  const path = registerScratchDocument({ id: 'qa-save', title: 'Untitled', content: '', language: 'plaintext' });
  updateScratchDocument(path, 'ação\n日本語');
  expect(getScratchDocument(path)?.content).toBe('ação\n日本語');
  expect(scratchSavePath('/tmp/qa', 'sub/ação.txt')).toBe('/tmp/qa/sub/ação.txt');
});
it('rejects absolute, traversal, empty, control and ambiguous targets before any write', () => {
  for (const name of ['', '/tmp/x', '../x', 'a/../x', 'a//x', 'a/./x', 'C:\\x', 'a\0.txt']) expect(() => scratchSavePath('/tmp/qa', name)).toThrow();
});
