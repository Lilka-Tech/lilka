import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryPolicyConfigSchema } from '@/server/shared/dotagents/dotagents-memory.schema';

const writes: Record<string, any>[] = [];
const policy = MemoryPolicyConfigSchema.parse({});
const policyData = { config: policy, sources: [{ scope: 'project', path: '/project/.agents/memories/config.yaml', exists: true }] };
const hooksFile = {
  version: 1 as const,
  hooks: {
    Stop: [{ id: 'extractor', action: 'run_agent_task' as const, enabled: true, async: false, model_tier: 'system1' as const }],
  },
};
// Stable references: real tRPC returns the same data object between renders.
const hooksData = { file: hooksFile, sources: [] };

mock.module('@/client/lilka/service', () => ({
  trpc: {
    memoryRouter: {
      readMemoryPolicy: {
        useQuery: () => ({ data: policyData, isLoading: false, isError: false, refetch: async () => undefined }),
      },
      writeMemoryPolicy: {
        useMutation: (options?: { onSuccess?: (data: { path: string; config: unknown }) => void }) => ({
          mutate: (input: Record<string, any>) => {
            writes.push(input);
            options?.onSuccess?.({ path: '/project/.agents/memories/config.yaml', config: input.config });
          },
          isPending: false,
          isSuccess: true,
          isError: false,
        }),
      },
    },
    hookConfigurationRouter: {
      readMemoryHooks: {
        useQuery: () => ({ data: hooksData, isError: false, refetch: async () => undefined }),
      },
      writeMemoryHooks: {
        useMutation: (options?: { onSuccess?: () => void }) => ({
          mutate: (input: Record<string, any>) => {
            writes.push(input);
            options?.onSuccess?.();
          },
          isPending: false,
          isSuccess: true,
          isError: false,
        }),
      },
    },
    providerRouter: { queryProviders: { useQuery: () => ({ data: [] }) } },
  },
}));

async function setup() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as unknown as HTMLElement);
  const close = async () => {
    await act(async () => root.unmount());
    await browser.happyDOM.close();
  };
  return { browser, host, root, close };
}

function button(host: Element, label: string): HTMLButtonElement | undefined {
  return [...host.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === label);
}

it('renders the injection precedence policy without consolidation/retention/prune controls and saves updated precedence', async () => {
  const { browser, host, root, close } = await setup();
  const { MemoryPolicyPanel } = await import('@/client/lilka/features/memories/components/MemoryPolicyPanel');
  await act(async () => root.render(<MemoryPolicyPanel projectId="project-1" />));

  expect(host.textContent).toContain('Memory injection policy');
  expect(host.textContent).not.toContain('Consolidation');
  expect(host.textContent).not.toContain('Retention');
  expect(host.textContent).not.toContain('Prune consolidated facts');
  expect(host.textContent).not.toContain('Work artifacts');

  const technicalSelect = host.querySelector('select[aria-label="Technical context precedence"]') as HTMLSelectElement;
  expect(technicalSelect).not.toBeNull();
  const descriptor = Object.getOwnPropertyDescriptor(browser.HTMLSelectElement.prototype, 'value');
  await act(async () => {
    descriptor?.set?.call(technicalSelect, 'project>subproject>user');
    technicalSelect.dispatchEvent(new browser.Event('change', { bubbles: true }));
  });
  await act(async () => button(host, 'Save policy')?.click());

  expect(writes.at(-1)?.config.precedence.technical).toEqual(['project', 'subproject', 'user']);
  await close();
});

it('renders memory hooks and saves a model tier change', async () => {
  const { browser, host, root, close } = await setup();
  const { MemoryHooksPanel } = await import('@/client/lilka/features/hooks/MemoryHooksPanel');
  await act(async () => root.render(<MemoryHooksPanel projectId="project-1" />));

  expect(host.textContent).toContain('DotAgents memory hooks');
  expect(host.textContent).toContain('extractor');
  const select = host.querySelector('select[aria-label="extractor model tier"]') as HTMLSelectElement;
  const descriptor = Object.getOwnPropertyDescriptor(browser.HTMLSelectElement.prototype, 'value');
  await act(async () => {
    descriptor?.set?.call(select, 'reasoning');
    select.dispatchEvent(new browser.Event('change', { bubbles: true }));
  });
  await act(async () => button(host, 'Save')?.click());

  expect(writes.at(-1)?.file.hooks.Stop[0].model_tier).toBe('reasoning');
  await close();
});

it('renders the inline provider setup card on Home', async () => {
  const { host, root, close } = await setup();
  const { HomeProviderCard } = await import('@/client/lilka/features/home/HomeProviderCard');
  await act(async () => root.render(<HomeProviderCard onConfigure={() => undefined} />));

  expect(host.textContent).toContain('Connect a model provider');
  expect(host.textContent).toContain('Configure a provider and API key');
  expect(button(host, 'Configure providers')).toBeDefined();
  await close();
});
