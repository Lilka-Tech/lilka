import { expect, test } from 'bun:test';
import { historyMacDocumentPath } from '@/client/lilka/electron/history-mac-document';

test('requires matching native window identity before and after resolving a document', async () => {
  const expected = { appId: 'synthetic.editor', pid: 123, windowId: 456 };
  let observations = 0,
    changeAt = 99,
    executions = 0;
  const dependencies = {
    context: async () => (++observations >= changeAt ? { ...expected, windowId: 789 } : expected),
    run: (async (_file: string, args: string[], options: any) => {
      executions++;
      expect(args.slice(-2)).toEqual(['123', '456']);
      expect(options.timeout).toBe(5000);
      expect(options.maxBuffer).toBe(16384);
      return { stdout: JSON.stringify('file:///synthetic/document.txt') };
    }) as any,
    resolve: async () => '/synthetic/document.txt',
  };
  expect(await historyMacDocumentPath('window:456:0', expected, dependencies)).toBe('/synthetic/document.txt');
  for (changeAt of [1, 2, 3]) {
    observations = 0;
    expect(await historyMacDocumentPath('window:456:0', expected, dependencies)).toBeNull();
  }
  const before = executions;
  expect(await historyMacDocumentPath('screen:456:0', expected, dependencies)).toBeNull();
  expect(executions).toBe(before);
  observations = 0;
  changeAt = 99;
  expect(
    await historyMacDocumentPath('window:456:0', expected, {
      ...dependencies,
      run: (async () => {
        throw new Error('Permission denied');
      }) as any,
    }),
  ).toBeNull();
  expect(await historyMacDocumentPath('window:456:0', expected, { ...dependencies, run: (async () => ({ stdout: 'null' })) as any })).toBeNull();
});
