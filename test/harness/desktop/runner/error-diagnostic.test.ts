import { expect, test } from 'bun:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { boundedErrorDiagnostic, captureScenarioError } from './error-diagnostic.mjs';

test('aggregate/cause preserve ordering without mutation, stack or arbitrary payload', () => {
  const first = new Error('first', { cause: new Error('root') }),
    second = new Error('cleanup'),
    error = new AggregateError([first, second], 'primary');
  Object.assign(error, { payload: 'PRIVATE_PAYLOAD' });
  const diagnostic = boundedErrorDiagnostic(error);
  expect(diagnostic.tree.errors.map((e: any) => e.message.text)).toEqual(['first', 'cleanup']);
  expect(diagnostic.tree.errors[0].cause.message.text).toBe('root');
  expect(error.errors[0]).toBe(first);
  expect(error.message).toBe('primary');
  expect(JSON.stringify(diagnostic)).not.toContain('PRIVATE_PAYLOAD');
  expect(JSON.stringify(diagnostic)).not.toContain('stack');
});
test('cycles, depth, huge fields and aggregate arrays have global bounds', () => {
  const error = new Error('x'.repeat(1000000));
  error.cause = error;
  const cycle = boundedErrorDiagnostic(error);
  expect(cycle.tree.message.text.length).toBe(1024);
  expect(cycle.tree.message.truncated).toBe(true);
  expect(cycle.tree.cause.omitted).toBe('cycle-or-shared-reference');
  const huge = boundedErrorDiagnostic(
    new AggregateError(
      Array.from({ length: 1000 }, () => new Error('y'.repeat(5000))),
      'many',
    ),
  );
  expect(huge.nodes).toBe(16);
  expect(huge.tree.omittedErrors).toBe(985);
  expect(JSON.stringify(huge).length).toBeLessThan(20000);
  let deep = new Error('end');
  for (let i = 0; i < 10; i++) deep = new Error('next', { cause: deep });
  expect(JSON.stringify(boundedErrorDiagnostic(deep))).toContain('depth-limit');
});
test('hostile getters/iterators are never invoked', () => {
  let reads = 0;
  const error = {};
  for (const key of ['name', 'message', 'cause', 'errors', 'stack', 'payload'])
    Object.defineProperty(error, key, {
      get() {
        reads++;
        throw Error('getter');
      },
    });
  boundedErrorDiagnostic(error);
  const array = [];
  Object.defineProperty(array, '0', {
    get() {
      reads++;
      throw Error('index');
    },
  });
  Object.defineProperty(array, Symbol.iterator, {
    get() {
      reads++;
      throw Error('iterator');
    },
  });
  boundedErrorDiagnostic(Object.assign(new Error('safe'), { errors: array }));
  expect(reads).toBe(0);
});
test('actual failed scenario capture precedes cleanup and evidence failure never replaces source', async () => {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const artifacts = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'error-proof-'));
  const error = new AggregateError([new Error('actual cause')], 'scenario failed'),
    report: any = {};
  let cleanup = false;
  try {
    throw error;
  } catch (caught) {
    await captureScenarioError({ error: caught, report, artifacts });
    expect(cleanup).toBe(false);
    expect(JSON.parse(await readFile(path.join(artifacts, 'scenario-error-diagnostic.json'), 'utf8')).diagnostic.tree.errors[0].message.text).toBe(
      'actual cause',
    );
  } finally {
    cleanup = true;
  }
  expect(cleanup).toBe(true);
  await captureScenarioError({ error, report, artifacts });
  expect(report.diagnosticEvidenceWriteError.tree.message.text).toContain('exist');
  expect(error.message).toBe('scenario failed');
});
