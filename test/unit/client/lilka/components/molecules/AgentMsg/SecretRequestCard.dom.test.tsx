import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';

let configuredNames: string[] = [];
const savedPayloads: Array<unknown> = [];

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      localSecretRouter: {
        queryScopedSecretsStatus: { invalidate: async () => {} },
        listUserProjectSecrets: { invalidate: async () => {} },
        getProjectEnvInfo: { invalidate: async () => {} },
      },
    }),
    localSecretRouter: {
      queryScopedSecretsStatus: {
        useQuery: () => ({
          data: { scope: 'project', targetPath: '/repo/.agents/.env', configuredNames },
          isLoading: false,
          error: null,
        }),
      },
      saveScopedSecrets: {
        useMutation: (opts?: { onSuccess?: () => void }) => ({
          isPending: false,
          mutateAsync: async (input: { entries: Array<{ name: string; value: string }> }) => {
            savedPayloads.push(input);
            configuredNames = [...new Set([...configuredNames, ...input.entries.map((entry) => entry.name)])];
            opts?.onSuccess?.();
            return {
              scope: 'project',
              targetPath: '/repo/.agents/.env',
              savedNames: input.entries.map((entry) => entry.name),
            };
          },
        }),
      },
    },
  },
}));

let dom: Window;
let container: HTMLElement;
let root: Root;

beforeEach(() => {
  dom = new Window();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).window = dom as any;
  (globalThis as any).document = dom.document as any;
  container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  configuredNames = [];
  savedPayloads.length = 0;
});

afterEach(() => {
  act(() => root?.unmount());
});

it('saves secrets via tRPC and sends only key names (never secret values) when continuing', async () => {
  const { SecretRequestCard } = await import('@/client/lilka/components/molecules/AgentMsg/SecretRequestCard');
  const { createRoot } = await import('react-dom/client');
  const continuedMessages: string[] = [];

  root = createRoot(container);
  await act(async () => {
    root.render(
      <SecretRequestCard
        projectId="00000000-0000-4000-8000-000000000101"
        onContinue={(text) => continuedMessages.push(text)}
        marker={{
          scope: 'project',
          targetPath: '/repo/.agents/.env',
          title: 'Configure GitHub access',
          reason: 'Required to open pull requests.',
          items: [
            { key: 'GITHUB_TOKEN', label: 'GitHub Token', required: true },
            { key: 'OPTIONAL_HOOK', required: false },
          ],
          alreadyConfigured: [],
          missing: ['GITHUB_TOKEN', 'OPTIONAL_HOOK'],
        }}
      />,
    );
  });

  expect(container.textContent).toContain('Configure GitHub access');
  expect(container.textContent).toContain('GITHUB_TOKEN');
  expect(container.textContent).toContain('.agents/.env');

  const input = container.querySelector('input[aria-label="GITHUB_TOKEN"]') as HTMLInputElement;
  expect(input).toBeTruthy();
  expect(input.type).toBe('password');

  const secretValue = 'ghp_super_secret_do_not_leak_12345';
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(input, secretValue);
    input.dispatchEvent(new dom.Event('input', { bubbles: true }));
  });

  const submitButton = container.querySelector('button[type="submit"]') as HTMLButtonElement;
  expect(submitButton).toBeTruthy();
  expect(submitButton.disabled).toBe(false);

  await act(async () => {
    submitButton.click();
  });

  expect(savedPayloads).toHaveLength(1);
  expect(savedPayloads[0]).toEqual({
    scope: 'project',
    projectId: '00000000-0000-4000-8000-000000000101',
    entries: [{ name: 'GITHUB_TOKEN', value: secretValue }],
  });

  expect(continuedMessages).toHaveLength(1);
  expect(continuedMessages[0]).toContain('GITHUB_TOKEN');
  expect(continuedMessages[0]).not.toContain(secretValue);
  expect(container.textContent).not.toContain(secretValue);
});
