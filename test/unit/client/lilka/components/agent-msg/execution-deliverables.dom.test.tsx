import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('keeps simple replies empty, shows partial evidence and copies only the recorded execution', async () => {
  const window = new Window();
  Object.assign(globalThis, { window, document: window.document, navigator: window.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  let copied = '';
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (value: string) => {
        copied = value;
      },
    },
  });
  const { createRoot } = await import('react-dom/client');
  const { ExecutionDeliverables } = await import('@/client/lilka/components/molecules/AgentMsg/ExecutionDeliverables');
  const { ToolPresentationSecretsContext } = await import('@/client/lilka/components/molecules/AgentMsg/ExecutionPresentation');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const parts: any[] = [
    {
      type: 'tool-call',
      toolCall: {
        id: 'write-a',
        name: 'file_write',
        status: 'done',
        input: '{"path":"/project/alpha.txt","content":"new"}',
        out: 'Successfully wrote to /project/alpha.txt',
      },
    },
    {
      type: 'tool-call',
      toolCall: {
        id: 'test-b',
        name: 'run_validation',
        status: 'error',
        input: '{"command":"bun test"}',
        out: '{"passed":false,"exitCode":1,"output":"password=QA_SECRET"}',
      },
    },
  ];
  try {
    await act(async () => root.render(<ExecutionDeliverables parts={[{ type: 'text', text: 'Olá' }]} status="completed" />));
    expect(container.textContent).toBe('');
    await act(async () => root.render(<ExecutionDeliverables parts={parts} status="running" />));
    expect(container.textContent).toBe('');
    await act(async () =>
      root.render(
        <ToolPresentationSecretsContext.Provider value={['QA_SECRET']}>
          <ExecutionDeliverables parts={parts} status="completed" projectId="project-a" />
        </ToolPresentationSecretsContext.Provider>,
      ),
    );
    expect(container.textContent).toContain('Resultado parcial');
    expect(container.textContent).toContain('Validação não passou: bun test');
    expect(container.textContent).toContain('/project/alpha.txt');
    expect(container.textContent).not.toContain('QA_SECRET');
    expect(container.querySelectorAll('button').length).toBeGreaterThan(0);
    const copy = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Copiar resultado')!;
    await act(async () => copy.click());
    expect(copied).toContain('Não passou: bun test');
    expect(copied).not.toContain('QA_SECRET');
    expect(copied).not.toContain('old.txt');
    await act(async () => root.render(<ExecutionDeliverables parts={[parts[0]]} status="cancelled" />));
    expect(container.textContent).toContain('Resultado parcial');
    expect(container.textContent).toContain('Validação não registrada');
  } finally {
    await act(async () => root.unmount());
    await window.happyDOM.close();
  }
});
