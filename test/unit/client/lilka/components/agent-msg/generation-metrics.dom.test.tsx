import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('defaults off, exposes real final metrics, and never represents missing values as zero', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    localStorage: window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { ConversationPresentationProvider, useConversationPresentation } = await import('@/client/lilka/contexts/ConversationPresentationContext');
  const { GenerationMetricsView } = await import('@/client/lilka/components/molecules/AgentMsg/GenerationMetricsView');
  let preference: NonNullable<ReturnType<typeof useConversationPresentation>>;
  let props: Parameters<typeof GenerationMetricsView>[0] = { streaming: false };
  function Probe() {
    preference = useConversationPresentation()!;
    return <GenerationMetricsView {...props} />;
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = () =>
    act(async () =>
      root.render(
        <ConversationPresentationProvider principal="metrics-test">
          <Probe />
        </ConversationPresentationProvider>,
      ),
    );
  try {
    await render();
    expect(container.textContent).toBe('');
    await act(async () => preference!.setShowMetrics(true));
    expect(container.textContent).toContain('No timing or token data');
    expect(container.textContent).not.toContain('US$ 0');
    props = {
      streaming: false,
      duration: '15 s',
      usage: { inputTokens: 100, outputTokens: 60, costStatus: 'calculated' },
      telemetry: { version: 1, source: 'lilka-observed-ai-stream', timeToFirstDeltaMs: 200, outputTokens: 60, generationIntervalMs: 2000 },
    };
    await render();
    expect(container.textContent).toContain('30 tokens/s');
    expect(container.textContent).toContain('200 ms');
    expect(container.textContent).not.toContain('US$ 0');
    props = { ...props, usage: { costStatus: 'local' } };
    await render();
    expect(container.textContent).toContain('Local, no per-token charge');
    props = { ...props, usage: { costStatus: 'calculated', costUsd: 0.25 } };
    await render();
    expect(container.textContent).toContain('US$ 0.25');
    props = { ...props, usage: { costStatus: 'calculated', costUsd: 0.0004 } };
    await render();
    expect(container.textContent).toContain('US$ 0.0004');
    props = { streaming: false, duration: '10s', outputText: 'x'.repeat(400) };
    await render();
    expect(container.textContent).toContain('≈ 10 tokens/s');
    expect(container.textContent).toContain('≈ 100');
    expect(container.textContent).not.toContain('Unavailable');
    expect(container.textContent).not.toContain('without estimating');
    props = { ...props, streaming: true };
    await render();
    expect(container.textContent).toBe('');
    expect(container.textContent).not.toContain('30 tokens/s');
    await act(async () => preference!.setShowMetrics(false));
    expect(container.textContent).toBe('');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
