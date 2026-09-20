import { expect, test } from 'bun:test';
import { resolveMemoryWriteOperation } from '@/server/lilka/cognitive-runtime/domain/services/memory-write-routing';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

const engine = { kind: 'model', id: '00000000-0000-4000-8000-000000000001' };
const schema = {
  type: 'object',
  properties: { scope: { enum: ['user', 'project'] }, body: { type: 'string' } },
  required: ['scope', 'body'],
  additionalProperties: false,
};
const policy = (overrides: object = {}) =>
  CognitivePolicySchema.parse({ version: 1, controller: 'closed', routes: { memory_write: { engines: [engine] } }, ...overrides });

test.each([
  'write_operational_memory',
  'write_investigative_memory',
  'create_memory',
  'update_memory',
  'delete_memory',
  'update_memory_profile',
])('configured memory_write routes the original open arguments of %s', (toolName) => {
  expect(resolveMemoryWriteOperation(policy(), toolName, schema)).toBe('memory_write');
});
test('legacy/null and absent routes preserve their original argument controller', () => {
  expect(resolveMemoryWriteOperation(null, 'write_operational_memory', schema)).toBeUndefined();
  expect(resolveMemoryWriteOperation(policy({ routes: {} }), 'write_operational_memory', schema)).toBeUndefined();
  expect(resolveMemoryWriteOperation(policy(), 'write_file', schema)).toBeUndefined();
});
test('closed-only mutations need no generative engine, and classification never mutates schemas', () => {
  const closed = {
    type: 'object',
    properties: { scope: { enum: ['user', 'project'] }, confirmed: { type: 'boolean' }, record: { const: 'runtime-selected-id' } },
    required: ['scope', 'confirmed', 'record'],
  };
  const snapshot = structuredClone(closed);
  expect(resolveMemoryWriteOperation(policy(), 'delete_memory', closed)).toBeUndefined();
  expect(closed).toEqual(snapshot);
  expect(schema.properties.body).toEqual({ type: 'string' });
});
test('write disabled rejects even a fully closed mutation, and empty writer routes do not fall back', () => {
  expect(() => resolveMemoryWriteOperation(policy({ memory: { writeMode: 'disabled' } }), 'delete_memory', { type: 'object', properties: {} })).toThrow(
    'memory_write_disabled',
  );
  expect(() => resolveMemoryWriteOperation(policy({ routes: { memory_write: { engines: [] } } }), 'write_operational_memory', schema)).toThrow(
    'operation_disabled',
  );
});
