import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { CognitivePolicyEngineOption } from '@/client/lilka/features/console/views/AgentsView/tabs/CognitivePolicyEditor';
import type { CognitivePolicy, CognitiveRoute } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';

const decision = { kind: 'decision' as const, id: '10000000-0000-4000-8000-000000000001' as const };
const model = { kind: 'model' as const, id: '10000000-0000-4000-8000-000000000002' as const };
const fallback = { kind: 'model' as const, id: '10000000-0000-4000-8000-000000000003' as const };
const remote = { kind: 'acp' as const, id: '10000000-0000-4000-8000-000000000004' as const };

function route(engines = [model] as CognitiveRoute['engines']): CognitiveRoute {
  return { engines, fallbackOn: ['error', 'timeout'], onUnsupported: 'error', timeoutMs: 30000, maxRetries: 0, preferSpeculativeFanOut: true };
}

function policy(): CognitivePolicy {
  return {
    version: 1,
    preset: ExecutionStrategy.SYSTEM_2_ONLY,
    controller: 'generative',
    routes: { loop: route(), generation: route(), tool_selection: route([decision]), knowledge_selection: route([decision]) },
    deniedEngines: [],
    memory: { retrieval: true, scopes: ['user', 'project'], selectionFallback: 'retrieval_order', writeMode: 'tools', maxResults: 6 },
    knowledge: { retrieval: true, selectionFallback: 'retrieval_order' },
    children: { namedPolicy: 'own', dynamicPolicy: 'inherit_snapshot' },
  };
}

const engines = [
  { ref: decision, name: 'Closed selector', capabilities: ['selection', 'ranking', 'confidence', 'speculative_fan_out'] },
  { ref: model, name: 'Local writer', capabilities: ['generation', 'reasoning', 'coding', 'selection', 'structured_output'] },
  { ref: fallback, name: 'Backup writer', capabilities: ['generation', 'reasoning', 'coding', 'selection', 'structured_output'] },
  { ref: remote, name: 'Remote agent', capabilities: ['external_loop', 'generation'] },
] as const;

type BrowserContext = {
  container: HTMLDivElement;
  changes: Array<CognitivePolicy | null>;
  select: (label: string, value: string) => Promise<void>;
  click: (label: string) => Promise<void>;
  number: (label: string, value: string) => Promise<void>;
};

async function withEditor(
  initial: CognitivePolicy | null,
  run: (context: BrowserContext) => Promise<void>,
  options: {
    effectivePolicy?: CognitivePolicy;
    presetFactory?: (preset: ExecutionStrategy) => CognitivePolicy;
    engines?: readonly CognitivePolicyEngineOption[];
  } = {},
) {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { CognitivePolicyEditor } = await import('@/client/lilka/features/console/views/AgentsView/tabs/CognitivePolicyEditor');
  const changes: Array<CognitivePolicy | null> = [];
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  function Harness() {
    const [saved, setSaved] = useState(initial);
    return (
      <CognitivePolicyEditor
        policy={saved}
        effectivePolicy={options.effectivePolicy ?? policy()}
        engines={options.engines ?? engines}
        onPresetSelection={options.presetFactory ?? ((preset) => ({ ...policy(), preset }))}
        onChange={(next) => {
          changes.push(next);
          setSaved(next);
        }}
      />
    );
  }
  const element = <T extends HTMLElement>(label: string) => {
    const found = container.querySelector<T>(`[aria-label="${label}"]`);
    if (!found) throw new Error(`Missing editor control: ${label}`);
    return found;
  };
  try {
    await act(async () => root.render(<Harness />));
    await run({
      container,
      changes,
      select: async (label, value) => {
        await act(async () => {
          const select = element<HTMLSelectElement>(label);
          select.value = value;
          select.dispatchEvent(new browser.Event('change', { bubbles: true }));
        });
      },
      click: async (label) => {
        await act(async () => element<HTMLButtonElement>(label).click());
      },
      number: async (label, value) => {
        await act(async () => {
          const input = element<HTMLInputElement>(label);
          input.value = value;
          input.dispatchEvent(new browser.Event('input', { bubbles: true }));
        });
      },
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
}

it('explains external subscription providers are available through legacy settings and disables incompatible policy choices (CRU-05/25/27)', async () => {
  await withEditor(
    policy(),
    async ({ container }) => {
      expect(container.textContent).toContain(
        'This provider uses its own agent loop. Use legacy settings until explicit cognitive policies support this integration.',
      );
      const option = container.querySelector<HTMLOptionElement>(`select[aria-label="Loop controller primary engine"] option[value="model:${model.id}"]`);
      expect(option?.disabled).toBe(true);
      expect(container.textContent).not.toContain('provider_requires_external_loop');
    },
    { engines: [{ ref: model, name: 'Existing subscription model', capabilities: [], unavailableReason: 'provider_requires_external_loop' }] },
  );
});

it('inspects legacy policy without a write and explicitly restores legacy interpretation (CRU-02/25)', async () => {
  await withEditor(null, async ({ container, changes, click }) => {
    expect(container.textContent).toContain('Legacy settings');
    expect(container.textContent).toContain('Local writer');
    expect(changes).toEqual([]);
    await click('Customize current policy');
    expect(changes.at(-1)).toEqual({ ...policy(), preset: undefined });
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Cognitive preset"]')?.value).toBe('custom');
    await click('Use legacy settings');
    expect(changes.at(-1)).toBeNull();
  });
});

it('expands each of the four presets into one editable policy payload (CRU-02)', async () => {
  const requested: ExecutionStrategy[] = [];
  const presets = Object.values(ExecutionStrategy);
  const expanded = Object.fromEntries(
    presets.map((preset) => [preset, { ...policy(), preset, controller: preset.startsWith('system_1') ? 'closed' : 'generative' }]),
  ) as Record<ExecutionStrategy, CognitivePolicy>;
  await withEditor(
    null,
    async ({ container, changes, select }) => {
      const labels = [...container.querySelectorAll('[aria-label="Cognitive preset"] option')].map((option) => option.textContent);
      expect(labels).toEqual(['Legacy settings', 'Custom', 'System 2 Only', 'System 2 First', 'System 1 First', 'System 1 Only']);
      for (const preset of presets) {
        await select('Cognitive preset', preset);
        expect(changes.at(-1)).toEqual(expanded[preset]);
      }
      expect(requested).toEqual(presets);
      expect(changes).toHaveLength(4);
    },
    {
      presetFactory: (preset) => {
        requested.push(preset);
        return expanded[preset];
      },
    },
  );
});

it('customizes primary and ordered fallback engines without copying unrelated routes (CRU-02/25)', async () => {
  await withEditor(policy(), async ({ container, changes, select, click }) => {
    await select('Generation primary engine', `model:${fallback.id}`);
    expect(changes.at(-1)?.routes.generation?.engines).toEqual([fallback]);
    expect(changes.at(-1)?.preset).toBeUndefined();
    expect(changes.at(-1)?.routes.tool_selection?.engines).toEqual([decision]);
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Cognitive preset"]')?.value).toBe('custom');
    await select('Generation add fallback', `model:${model.id}`);
    expect(changes.at(-1)?.routes.generation?.engines).toEqual([fallback, model]);
    await click('Generation move Local writer earlier');
    expect(changes.at(-1)?.routes.generation?.engines).toEqual([model, fallback]);
    await click('Generation remove Backup writer');
    expect(changes.at(-1)?.routes.generation?.engines).toEqual([model]);
    await select('Generation primary engine', '');
    expect(changes.at(-1)?.routes.generation?.engines).toEqual([]);
    expect(container.textContent).toContain('Generation: no engine configured');
  });
});

it('identifies incompatible, missing and denied engines by operation before saving (CRU-05/25)', async () => {
  const missing = { kind: 'model' as const, id: '10000000-0000-4000-8000-000000000099' as const };
  const invalid = {
    ...policy(),
    deniedEngines: [model],
    routes: { generation: route([decision]), coding: route([missing]), loop: route([model]), tool_selection: route([remote]) },
  };
  await withEditor(invalid, async ({ container, changes }) => {
    expect(container.textContent).toContain('Generation: Closed selector does not support generation');
    expect(container.textContent).toContain(`Coding: missing engine model:${missing.id}`);
    expect(container.textContent).toContain('Loop controller: Local writer is denied');
    expect(container.textContent).toContain('Tool selection: Remote agent Available only as the loop controller');
    const unavailableOption = container.querySelector<HTMLOptionElement>(`[aria-label="Generation primary engine"] option[value="decision:${decision.id}"]`);
    expect(unavailableOption?.disabled).toBe(true);
    expect(changes).toEqual([]);
  });
});

it('saves explicit fallback triggers, timeout, retries and confidence without enabling hidden fallbacks (CRU-25)', async () => {
  await withEditor(policy(), async ({ container, changes, click, select, number }) => {
    await number('Tool selection timeout in milliseconds', '4500');
    await number('Tool selection retries', '2');
    await number('Tool selection minimum confidence', '0.85');
    await click('Tool selection fallback on error');
    await click('Tool selection fallback on unsupported');
    await select('Tool selection unsupported behavior', 'skip');
    expect(changes.at(-1)?.routes.tool_selection).toEqual({
      engines: [decision],
      fallbackOn: ['timeout', 'unsupported'],
      onUnsupported: 'skip',
      timeoutMs: 4500,
      maxRetries: 2,
      minConfidence: 0.85,
      preferSpeculativeFanOut: true,
    });
    await click('Tool selection fallback on timeout');
    await click('Tool selection fallback on unsupported');
    expect(changes.at(-1)?.routes.tool_selection?.fallbackOn).toEqual([]);
    expect(container.textContent).toContain('Fallback is disabled for this operation');
    const count = changes.length;
    await number('Tool selection minimum confidence', '1.5');
    expect(changes).toHaveLength(count);
    expect(container.textContent).toContain('Enter a value between 0 and 1');
  });
});

it('makes memory scopes, writes, Knowledge behavior, denials and child policy explicit (CRU-25)', async () => {
  await withEditor(policy(), async ({ container, changes, click, select, number }) => {
    await click('Retrieve memory');
    await click('Memory scope user');
    await number('Maximum memory results', '3');
    await select('Memory write behavior', 'disabled');
    await select('Memory selection fallback', 'skip');
    await click('Retrieve Knowledge');
    await select('Knowledge selection fallback', 'error');
    await click('Deny Backup writer');
    expect(changes.at(-1)?.memory).toEqual({ retrieval: false, scopes: ['project'], maxResults: 3, writeMode: 'disabled', selectionFallback: 'skip' });
    expect(changes.at(-1)?.knowledge).toEqual({ retrieval: false, selectionFallback: 'error' });
    expect(changes.at(-1)?.deniedEngines).toEqual([fallback]);
    expect(container.textContent).toContain('Saved subagents use their own policy');
    expect(container.textContent).toContain('Dynamic subagents inherit a snapshot');
  });
});

it('shows capabilities and lets the user remove a denied engine missing from the catalog (CRU-05/25)', async () => {
  const missing = { kind: 'model' as const, id: '10000000-0000-4000-8000-000000000099' as const };
  await withEditor({ ...policy(), deniedEngines: [missing] }, async ({ container, changes, click }) => {
    expect(container.textContent).toContain('Closed selector: selection, ranking, confidence, speculative_fan_out');
    await click(`Deny model:${missing.id}`);
    expect(changes.at(-1)?.deniedEngines).toEqual([]);
  });
});

it('configures escalation only to a configured open operation and allows deliberate removal (CRU-25)', async () => {
  await withEditor(policy(), async ({ container, changes, select }) => {
    const targets = [...container.querySelectorAll<HTMLOptionElement>('[aria-label="Tool selection escalate to operation"] option')].map(
      (option) => option.value,
    );
    expect(targets).toEqual(['', 'generation']);
    await select('Tool selection escalate to operation', 'generation');
    expect(changes.at(-1)?.routes.tool_selection?.escalateTo).toBe('generation');
    expect(changes.at(-1)?.routes.tool_selection?.fallbackOn).toEqual(['error', 'timeout']);
    expect(changes.at(-1)?.routes.generation?.engines).toEqual([model]);
    await select('Tool selection escalate to operation', '');
    expect(changes.at(-1)?.routes.tool_selection?.escalateTo).toBeUndefined();
    expect(container.textContent).toContain('Escalation runs only after an allowed fallback condition');
  });
});

it('localizes the policy controls in Portuguese and Spanish (CRU-25)', async () => {
  const { setUiLanguage } = await import('@/client/lilka/i18n');
  try {
    for (const locale of ['pt', 'es'] as const) {
      setUiLanguage(locale);
      await withEditor(policy(), async ({ container }) => {
        expect(container.textContent).toContain('Política cognitiva');
        expect(container.querySelector('[aria-label="Preset cognitivo"]')).not.toBeNull();
        expect(container.textContent).toContain(locale === 'pt' ? 'Inspecionar política efetiva' : 'Inspeccionar política efectiva');
        expect(container.textContent).not.toContain('Choose how this Agent thinks');
      });
    }
  } finally {
    setUiLanguage('en');
  }
});

it('explains explicit auxiliary roles and rejects ACP action routing and internal coding roles (CRU-05/25)', async () => {
  const configured = { ...policy(), routes: { ...policy().routes, loop: route([remote]), coding: route([remote]) } };
  await withEditor(configured, async ({ container }) => {
    expect(container.textContent).toContain('The loop engine controls messages and tool calls');
    expect(container.textContent).toContain('they do not automatically route tasks by subject');
    expect(container.textContent).toContain('ACP retries and fallback apply before the prompt is sent');
    expect(container.textContent).toContain('ACP controls its own loop and cannot apply an independent Tool selection route');
    expect(container.textContent).toContain('Coding: Remote agent Available only as the loop controller');
    const option = container.querySelector<HTMLOptionElement>(`[aria-label="Coding primary engine"] option[value="acp:${remote.id}"]`);
    expect(option?.disabled).toBe(true);
  });
});

it('keeps preset provenance without forbidding a custom coding-only escalation (CRU-02/05/25)', async () => {
  const configured: CognitivePolicy = {
    ...policy(),
    preset: ExecutionStrategy.SYSTEM_1_FIRST,
    controller: 'closed',
    routes: { loop: { ...route([decision]), fallbackOn: ['unsupported'], escalateTo: 'coding' }, coding: route([model]) },
  };
  await withEditor(configured, async ({ container }) => {
    expect(container.textContent).not.toContain('System 1 First needs a model generation route');
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Loop controller escalate to operation"]')?.value).toBe('coding');
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Coding primary engine"]')?.value).toBe(`model:${model.id}`);
    expect(container.textContent).toContain('Generation: no engine configured. This operation will fail explicitly if requested.');
  });
});

it('diagnoses model auxiliary routes that cannot be called from an ACP loop (CRU-05/25/27)', async () => {
  const labels = { reasoning: 'Reasoning', generation: 'Generation', coding: 'Coding', memory_write: 'Memory writing' };
  for (const [operation, label] of Object.entries(labels)) {
    const configured = { ...policy(), routes: { loop: route([remote]), [operation]: route([model]) } };
    await withEditor(configured, async ({ container }) => {
      expect(container.textContent).toContain(`ACP controls its own loop and cannot apply an independent ${label} route`);
    });
  }
});

it('offers candidate fallback for context selection and does not promise skipping a required generative result (CRU-25)', async () => {
  await withEditor(policy(), async ({ container }) => {
    for (const operation of ['Memory selection', 'Knowledge selection', 'Context selection']) {
      expect(container.querySelector(`[aria-label="${operation} escalate to operation"]`)).toBeNull();
    }
    for (const operation of ['Loop controller', 'Reasoning', 'Generation', 'Coding', 'Memory writing']) {
      expect(container.querySelector(`[aria-label="${operation} unsupported behavior"]`)).toBeNull();
    }
    expect(container.textContent).toContain('Selection returns only runtime-provided candidates');
    expect(container.textContent).toContain('This operation requires a result');
  });
});
