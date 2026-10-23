import 'reflect-metadata';
import { expect, test } from 'bun:test';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { routerCallOptionsForModel } from '@/server/lilka/models/domain/services/router-model.factory';

test('router preserves generic provider call settings and context', () => {
  const model = {
    name: 'Hosted model',
    provider: { name: 'openai' },
  } as ModelEntity;
  const prompt = [
    {
      role: 'user' as const,
      content: [{ type: 'text' as const, text: 'hello' }],
    },
  ];
  const call = routerCallOptionsForModel(model, {
    prompt,
    topP: 0.8,
    presencePenalty: 1,
    frequencyPenalty: 1,
    temperature: 0.2,
  });
  expect(call.prompt).toBe(prompt);
  expect(call.temperature).toBe(0.2);
  expect(call.topP).toBe(0.8);
  expect(call.presencePenalty).toBe(1);
  expect(call.frequencyPenalty).toBe(1);
});

test('router checks each concrete context and output budget before provider IO', () => {
  const model = {
    name: 'small',
    provider: { name: 'lmstudio' },
    contextWindow: 512,
  } as ModelEntity;
  const prompt = [
    {
      role: 'user' as const,
      content: [{ type: 'text' as const, text: 'hello' }],
    },
  ];
  const settings = routerCallOptionsForModel(model, {
    prompt,
    maxOutputTokens: 2048,
  });
  expect(settings.maxOutputTokens).toBeLessThan(512);
  expect(settings.maxOutputTokens).toBeGreaterThan(0);
  expect(() =>
    routerCallOptionsForModel(model, {
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'x'.repeat(2048) }] }],
    }),
  ).toThrow('ROUTER_CONTEXT_BUDGET_EXCEEDED');
});

test('text-only router participants receive no tools and cannot satisfy a required tool choice', () => {
  const model = { name: 'text only', provider: { name: 'local' }, supportsTools: false } as ModelEntity;
  const call = { prompt: [], tools: [{ type: 'function' as const, name: 'read', inputSchema: { type: 'object' as const } }] };
  expect(routerCallOptionsForModel(model, call).tools).toBeUndefined();
  expect(() => routerCallOptionsForModel(model, { ...call, toolChoice: { type: 'required' } })).toThrow('ROUTER_TOOLS_UNSUPPORTED');
});
