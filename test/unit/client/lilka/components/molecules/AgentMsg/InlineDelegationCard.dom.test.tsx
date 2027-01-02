import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { AgentMsgPart, AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { segmentExecutionParts } from '@/client/lilka/components/molecules/AgentMsg/ExecutionPresentation';
import { InlineDelegationCard, parseInlineDelegationMarker } from '@/client/lilka/components/molecules/AgentMsg/InlineDelegationCard';
import { isPromotedInlineDelegationPart } from '@/client/lilka/components/molecules/AgentMsg/tool-action-summary.helpers';

const SAMPLE_INLINE_DELEGATION = JSON.stringify({
  __lilka_render: 'inline_delegation',
  harnessLabel: 'Cursor',
  modelLabel: 'gpt-astra-6.3',
  status: 'completed',
  prompt: 'Implementar parser de rotas',
  resultText: 'Parser implementado com testes unitários passando.',
  durationMs: 1850,
  toolSteps: [
    { name: 'file_read', status: 'done' },
    { name: 'file_edit', status: 'done' },
  ],
});

describe('InlineDelegationCard', () => {
  it('parses __lilka_render inline_delegation marker and promotes it to a foreground segment', () => {
    const marker = parseInlineDelegationMarker(SAMPLE_INLINE_DELEGATION);
    expect(marker).not.toBeNull();
    expect(marker?.harnessLabel).toBe('Cursor');
    expect(marker?.modelLabel).toBe('gpt-astra-6.3');
    expect(marker?.toolSteps).toHaveLength(2);

    expect(parseInlineDelegationMarker('{"other":true}')).toBeNull();

    const toolCall: AgentMsgToolCall = {
      id: 'tc-del-1',
      name: 'delegate_task',
      input: '{"prompt":"Implementar parser de rotas"}',
      out: SAMPLE_INLINE_DELEGATION,
      status: 'done',
    };
    const part: AgentMsgPart = { type: 'tool-call', toolCall };
    expect(isPromotedInlineDelegationPart(part)).toBe(true);
    const segments = segmentExecutionParts([{ type: 'reasoning', text: 'Delegando...' }, part]);
    expect(segments.some((segment) => segment.kind === 'foreground' && segment.part === part)).toBe(true);
  });

  it('renders compact harness/model header and expands inline details on click', async () => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      Node: browser.Node,
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const marker = parseInlineDelegationMarker(SAMPLE_INLINE_DELEGATION)!;

    await act(async () => {
      root.render(<InlineDelegationCard {...marker} />);
    });

    const card = container.querySelector('[data-testid="inline-delegation-card"]');
    expect(card).not.toBeNull();
    expect(card?.textContent).toContain('Cursor:gpt-astra-6.3');
    expect(card?.textContent).toContain('1.9s');
    // Collapsed by default on completed delegations
    expect(card?.textContent).not.toContain('Parser implementado com testes unitários passando.');

    const toggleButton = card?.querySelector('button');
    expect(toggleButton?.getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      toggleButton?.click();
    });

    expect(toggleButton?.getAttribute('aria-expanded')).toBe('true');
    expect(card?.textContent).toContain('Implementar parser de rotas');
    expect(card?.textContent).toContain('file_read');
    expect(card?.textContent).toContain('file_edit');
    expect(card?.textContent).toContain('Parser implementado com testes unitários passando.');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
