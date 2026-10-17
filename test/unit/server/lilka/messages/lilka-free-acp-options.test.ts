import { expect, it } from 'bun:test';
import { lilkaFreeAcpOptions } from '@/server/lilka/messages/domain/services/lilka-free-acp-options';

it('prefers default free and agent mode over other free models or saved paid defaults', () => {
  expect(
    lilkaFreeAcpOptions({
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          type: 'select',
          currentValue: 'paid',
          options: [
            { value: 'paid', name: 'Paid' },
            { value: 'other:free', name: 'Free' },
            { value: 'default-free', name: 'Default Free' },
          ],
        },
        {
          id: 'mode',
          name: 'Mode',
          type: 'select',
          currentValue: 'plan',
          options: [
            { value: 'plan', name: 'Plan' },
            { value: 'agent', name: 'Agent' },
          ],
        },
      ],
      modes: null,
    }),
  ).toEqual({ model: 'default-free', mode: 'agent' });
});
it('uses the legacy agent mode and an explicitly free model when needed', () => {
  expect(
    lilkaFreeAcpOptions({
      configOptions: [{ id: 'model', name: 'Model', type: 'select', options: [{ value: 'test/model:free', name: 'Free' }] }],
      modes: {
        currentModeId: 'plan',
        availableModes: [
          { id: 'plan', name: 'Plan' },
          { id: 'agent', name: 'Agent' },
        ],
      },
    }),
  ).toEqual({ model: 'test/model:free', mode: 'agent' });
});
it('refuses a paid-only model selector instead of silently using its paid default', () => {
  expect(() =>
    lilkaFreeAcpOptions({ configOptions: [{ id: 'model', name: 'Model', type: 'select', options: [{ value: 'paid', name: 'Paid' }] }], modes: null }),
  ).toThrow('opção gratuita');
});
it('refuses an unverified default when an ACP exposes no model options', () => {
  expect(() => lilkaFreeAcpOptions({ configOptions: [], modes: null })).toThrow('não confirma');
});

it('prefers the OpenRouter free router in provider-prefixed ACP model catalogs', () => {
  expect(
    lilkaFreeAcpOptions({
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          type: 'select',
          options: [
            { value: 'openrouter/vendor/unavailable:free', name: 'Specific Free Model' },
            { value: 'openrouter/openrouter/free', name: 'OpenRouter Free Router' },
          ],
        },
      ],
      modes: null,
    }),
  ).toEqual({ model: 'openrouter/openrouter/free' });
});
