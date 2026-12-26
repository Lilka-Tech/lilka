import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';

let harnessCommands: Array<{ id: string; name: string; description: string }> = [];

mock.module('@/client/lilka/service', () => ({
  trpc: {
    commandRouter: {
      queryCommands: {
        useQuery: () => ({ data: harnessCommands, isLoading: false, isError: false }),
      },
    },
    messageRouter: {
      queryExecutionTargets: {
        useQuery: () => ({ data: [], isLoading: false, isError: false }),
      },
    },
  },
}));

const { PromptAssistPanel, usePromptAssist } =
  require('@/client/lilka/components/molecules/PromptAssist/PromptAssist') as typeof import('@/client/lilka/components/molecules/PromptAssist/PromptAssist');

function PickerHarness({ value, onSelected }: { value: string; onSelected: (option: { commandId?: string; commandOrigin?: string }) => void }) {
  const assist = usePromptAssist({
    value,
    projectId: '00000000-0000-0000-0000-000000000001',
    nativeCommands: [{ name: 'deploy', description: 'Native deployment' }],
  });
  const [activeIndex] = useState(0);
  return <PromptAssistPanel options={assist.options} activeIndex={activeIndex} onSelect={onSelected as never} />;
}

describe('PromptAssist Command lifecycle', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      navigator: browser.navigator,
      Node: browser.Node,
      HTMLElement: browser.HTMLElement,
      HTMLButtonElement: browser.HTMLButtonElement,
      Event: browser.Event,
      MouseEvent: browser.MouseEvent,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    harnessCommands = [{ id: 'command-a', name: 'deploy', description: 'Harness deployment' }];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('keeps Harness and ACP origins distinct, refreshes rename, and removes deleted commands', async () => {
    const selected: Array<{ commandId?: string; commandOrigin?: string }> = [];
    await act(async () => root.render(<PickerHarness value="/dep" onSelected={(option) => selected.push(option)} />));

    let buttons = [...container.querySelectorAll('button')];
    expect(buttons).toHaveLength(2);
    expect(container.textContent).toContain('Harness · Project');
    expect(container.textContent).toContain('ACP · Session');
    await act(async () => buttons[0]?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    await act(async () => buttons[1]?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(selected).toMatchObject([{ commandId: 'command-a', commandOrigin: 'harness' }, { commandOrigin: 'acp-native' }]);

    harnessCommands = [{ id: 'command-a', name: 'ship', description: 'Renamed' }];
    await act(async () => root.render(<PickerHarness value="/shi" onSelected={(option) => selected.push(option)} />));
    expect(container.textContent).toContain('ship');
    expect(container.textContent).not.toContain('Harness deployment');

    harnessCommands = [];
    await act(async () => root.render(<PickerHarness value="/shi" onSelected={(option) => selected.push(option)} />));
    buttons = [...container.querySelectorAll('button')];
    expect(buttons).toHaveLength(1);
    expect(container.textContent).toContain('No commands for /shi');
  });
});
