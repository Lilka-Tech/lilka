import { describe, expect, test } from 'bun:test';
import { ArgumentClassificationService } from '@/server/lilka/cognitive-runtime/domain/services/argument-classification.service';

describe('ArgumentClassificationService', () => {
  const service = new ArgumentClassificationService();

  test('enum parameter is closed', () => {
    const result = service.classifyToolParameters({
      type: 'object',
      properties: {
        directory: { type: 'string', enum: ['src', 'test'] },
      },
    });
    expect(result).toEqual([{ name: 'directory', closed: true, enumValues: ['src', 'test'] }]);
  });

  test('free string parameter is open', () => {
    expect(service.isClosedParameter({ type: 'string' })).toBe(false);
  });

  test('boolean parameter is closed', () => {
    expect(service.isClosedParameter({ type: 'boolean' })).toBe(true);
  });

  test('const parameter is closed', () => {
    expect(service.isClosedParameter({ const: 'fixed' })).toBe(true);
  });

  test('oneOf literals are closed', () => {
    const result = service.classifyToolParameters({
      type: 'object',
      properties: {
        mode: { oneOf: [{ const: 'a' }, { const: 'b' }] },
      },
    });
    expect(result[0]?.closed).toBe(true);
    expect(result[0]?.enumValues).toEqual(['a', 'b']);
  });

  test('mixed tool schema classifies each property independently', () => {
    const result = service.classifyToolParameters({
      type: 'object',
      properties: {
        directory: { type: 'string', enum: ['src'] },
        query: { type: 'string' },
      },
    });
    expect(result).toEqual([
      { name: 'directory', closed: true, enumValues: ['src'] },
      { name: 'query', closed: false },
    ]);
  });

  test('bounded integer with min and max is closed', () => {
    expect(service.isClosedParameter({ type: 'integer', minimum: 0, maximum: 3 })).toBe(true);
  });
});

// CRU-19: finite delegation arrays stay closed without enumerating their Cartesian product.
test('bounded arrays of offered literals are closed and retain no enumerated combinations', () => {
  const service = new ArgumentClassificationService();
  expect(
    service.classifyToolParameters({
      type: 'object',
      properties: { agents: { type: 'array', items: { enum: ['one', 'two'] }, minItems: 1, maxItems: 2, uniqueItems: true } },
    }),
  ).toEqual([{ name: 'agents', closed: true }]);
  for (const node of [
    { type: 'array', items: { enum: ['one'] } },
    { type: 'array', items: { enum: ['one'] }, maxItems: 101 },
    { type: 'array', items: { type: 'string' }, maxItems: 2 },
    { type: 'array', items: { enum: ['one'] }, maxItems: -1 },
  ])
    expect(service.isClosedParameter(node)).toBe(false);
});
