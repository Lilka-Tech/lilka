import { describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { HandoffFloatingPanel } from '@/client/lilka/features/ambient-capture/HandoffFloatingPanel';
import { HandoffOverlayLayer } from '@/client/lilka/features/ambient-capture/HandoffOverlayLayer';
import type { HandoffOverlayTelemetry } from '@/shared/models/handoff.schema';

type OverlayListener = (telemetry: HandoffOverlayTelemetry) => void;

function setupDom() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    Event: browser.Event,
    InputEvent: browser.InputEvent,
    KeyboardEvent: browser.KeyboardEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return browser;
}

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

function installElectronHandoffMock(browser: Window) {
  let telemetryListener: OverlayListener | null = null;
  const api = {
    sendPrompt: mock(async () => ({ ok: true })),
    approveAction: mock(async () => ({ ok: true })),
    rejectAction: mock(async () => ({ ok: true })),
    setOutputMode: mock(async () => ({ ok: true })),
    togglePause: mock(async () => ({ ok: true })),
    stop: mock(async () => ({ ok: true })),
    toggleInk: mock(async () => ({ ok: true })),
    startPtt: mock(async () => ({ ok: true })),
    stopPtt: mock(async () => ({ ok: true })),
    togglePtt: mock(async () => ({ ok: true })),
    setFocusableTemporarily: mock(async () => ({ ok: true })),
    onOverlayTelemetry: (cb: OverlayListener) => {
      telemetryListener = cb;
      return () => {
        telemetryListener = null;
      };
    },
  };
  (browser as unknown as { electronAPI?: unknown }).electronAPI = { isElectron: true, handoff: api };
  return {
    api,
    emitTelemetry: (telemetry: HandoffOverlayTelemetry) => telemetryListener?.(telemetry),
    hasListener: () => telemetryListener !== null,
  };
}

describe('HandoffFloatingPanel & HandoffOverlayLayer', () => {
  it('renders ready text mode, submits quick prompts, switches output modes, and toggles ink/pause/stop', async () => {
    const browser = setupDom();
    const { api } = installElectronHandoffMock(browser);
    const { createRoot } = await import('react-dom/client');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <HandoffFloatingPanel
            mode="handoff_ready"
            micRms={0.2}
            detail={{
              outputMode: 'text',
              voiceInputMode: 'ptt',
              topologyLabel: 'Jev + LLM',
              replyText: 'Pronto no Slack.',
              inkMode: false,
              inkMarkCount: 2,
              pttActive: false,
            }}
          />,
        );
      });

      expect(container.textContent).toContain('Jev + LLM');
      expect(container.textContent).toContain('Pronto no Slack.');
      expect(container.textContent).toContain('Finalizar');
      expect(container.textContent).toContain('2');

      const input = container.querySelector('input[aria-label="Comando para o Handoff"]') as HTMLInputElement;
      expect(input).toBeTruthy();

      await act(async () => {
        input.dispatchEvent(new window.Event('mousedown', { bubbles: true }));
        setInputValue(input, 'Abre a Calculadora');
      });
      expect(api.setFocusableTemporarily).toHaveBeenCalledWith(true);

      const form = input.closest('form')!;
      await act(async () => {
        form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      });
      expect(api.sendPrompt).toHaveBeenCalledWith('Abre a Calculadora');
      expect(api.setFocusableTemporarily).toHaveBeenCalledWith(false);

      const clickByLabel = async (label: string) => {
        const btn = container.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
        expect(btn).toBeTruthy();
        await act(async () => btn.click());
      };

      await clickByLabel('Modo voz');
      expect(api.setOutputMode).toHaveBeenCalledWith('voice');

      await clickByLabel('Apontar na tela com lápis');
      expect(api.toggleInk).toHaveBeenCalled();

      await clickByLabel('Pausar Handoff');
      expect(api.togglePause).toHaveBeenCalled();

      await clickByLabel('Parar Handoff');
      expect(api.stop).toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      await browser.happyDOM.close();
    }
  });

  it('renders silent compact pill and confirmation card with Enter/Escape shortcuts', async () => {
    const browser = setupDom();
    const { api } = installElectronHandoffMock(browser);
    const { createRoot } = await import('react-dom/client');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(<HandoffFloatingPanel mode="handoff_acting" micRms={0} detail={{ outputMode: 'silent' }} />);
      });
      expect(container.querySelector('[aria-label="Handoff modo silencioso"]')).toBeTruthy();

      const expandBtn = container.querySelector('button[aria-label="Expandir para modo texto"]') as HTMLButtonElement;
      await act(async () => expandBtn.click());
      expect(api.setOutputMode).toHaveBeenCalledWith('text');

      await act(async () => {
        root.render(
          <HandoffFloatingPanel
            mode="handoff_confirm"
            micRms={0}
            detail={{
              topologyLabel: 'Live + Jev',
              pendingConfirmation: {
                confirmationId: 'conf-42',
                action: { kind: 'click', label: 'Enviar e-mail' },
                assessment: { decision: 'confirm_user', risk: 'high', reason: 'Envio externo detectado', layer: 'deterministic' },
              },
            }}
          />,
        );
      });

      expect(container.textContent).toContain('Enviar e-mail');
      expect(container.textContent).toContain('Envio externo detectado');

      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(api.approveAction).toHaveBeenCalledWith('conf-42');
      expect(api.rejectAction).toHaveBeenCalledWith('conf-42');
    } finally {
      await act(async () => root.unmount());
      await browser.happyDOM.close();
    }
  });

  it('renders overlay telemetry for highlight, guide_callout, drag_preview, and clears cleanly', async () => {
    const browser = setupDom();
    const { emitTelemetry, hasListener } = installElectronHandoffMock(browser);
    const { createRoot } = await import('react-dom/client');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(<HandoffOverlayLayer />);
      });
      expect(hasListener()).toBe(true);

      await act(async () => {
        emitTelemetry({
          kind: 'highlight',
          label: 'Clicando em Salvar',
          tone: 'action',
          box: { x: 0.2, y: 0.3, width: 0.1, height: 0.05, normalized: true },
          ttlMs: 10_000,
        });
      });
      expect(container.textContent).toContain('Clicando em Salvar');

      await act(async () => {
        emitTelemetry({
          kind: 'guide_callout',
          label: 'Botão de Exportar',
          tone: 'guide',
          box: { x: 100, y: 120, width: 80, height: 32, normalized: false },
          ttlMs: 10_000,
        });
      });
      expect(container.textContent).toContain('Botão de Exportar');

      await act(async () => {
        emitTelemetry({
          kind: 'drag_preview',
          x: 50,
          y: 60,
          endX: 250,
          endY: 160,
          tone: 'action',
          ttlMs: 10_000,
        });
      });
      expect(container.querySelector('line')).toBeTruthy();

      await act(async () => {
        emitTelemetry({ kind: 'clear', tone: 'paused' });
      });
      expect(container.textContent).not.toContain('Botão de Exportar');
      expect(container.querySelector('line')).toBeNull();
    } finally {
      await act(async () => root.unmount());
      await browser.happyDOM.close();
    }
  });

  it('renders Hex-style AnnotatingPill with draw, manual frame capture, stop, and cancel controls without native title tooltips', async () => {
    const browser = setupDom();
    const triggered: string[] = [];
    let stateListener: ((state: { mode: string; detail?: Record<string, unknown> }) => void) | null = null;
    (browser as unknown as { electronAPI?: unknown }).electronAPI = {
      isElectron: true,
      ambient: {
        getState: async () => ({ mode: 'annotating', detail: { drawing: false, flagCount: 2 } }),
        onFloatingState: (cb: (state: { mode: string; detail?: Record<string, unknown> }) => void) => {
          stateListener = cb;
          return () => {
            stateListener = null;
          };
        },
        onFloatingMeter: () => () => undefined,
        onFloatingCommand: () => () => undefined,
        triggerAction: async (action: string) => {
          triggered.push(action);
          return { ok: true };
        },
      },
    };
    mock.module('@/client/lilka/service', () => ({
      trpc: {
        ambientCaptureRouter: {
          stopMeeting: { useMutation: () => ({ mutateAsync: async () => undefined, isPending: false }) },
          assignCaptureProject: { useMutation: () => ({ mutateAsync: async () => undefined, isPending: false }) },
          assignMeetingProject: { useMutation: () => ({ mutateAsync: async () => undefined, isPending: false }) },
        },
        projectRouter: { queryProjects: { useQuery: () => ({ data: [] }) } },
      },
    }));

    const [{ createRoot }, { FloatingBarApp }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/ambient-capture/FloatingBarApp'),
    ]);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(<FloatingBarApp />);
      });
      await act(async () => {
        stateListener?.({ mode: 'annotating', detail: { drawing: false, flagCount: 2 } });
      });

      expect(container.querySelectorAll('[title]').length).toBe(0);

      for (const label of ['Desenhar na tela', 'Capturar frame da tela', 'Finalizar e salvar captura', 'Cancelar captura']) {
        const btn = container.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
        expect(btn).not.toBeNull();
        await act(async () => btn!.click());
      }
      expect(triggered).toEqual(['annotate_toggle_pencil', 'annotate_capture_frame', 'annotate_stop', 'annotate_cancel']);
    } finally {
      await act(async () => root.unmount());
      await browser.happyDOM.close();
    }
  });

  it('renders meeting_offer with project binding and call-ended countdown keep-recording control', async () => {
    const browser = setupDom();
    const startMeetingCalls: Array<Record<string, unknown>> = [];
    const keepRecordingCalls: number[] = [];
    let stateListener: ((state: { mode: string; detail?: Record<string, unknown> }) => void) | null = null;
    let commandListener: ((payload: { command: string }) => void) | null = null;
    (browser as unknown as { electronAPI?: unknown }).electronAPI = {
      isElectron: true,
      ambient: {
        getState: async () => ({
          mode: 'meeting_offer',
          detail: {
            offerId: 'offer-1',
            providerKey: 'meet.google.com',
            sourceLabel: 'Google Meet',
            bundleId: 'company.thebrowser.dia',
            pid: 321,
            windowTitle: 'Weekly Sync',
            defaultProjectId: '11111111-1111-4111-8111-111111111111',
          },
        }),
        onFloatingState: (cb: (state: { mode: string; detail?: Record<string, unknown> }) => void) => {
          stateListener = cb;
          return () => {
            stateListener = null;
          };
        },
        onFloatingMeter: () => () => undefined,
        onFloatingCommand: (cb: (payload: { command: string }) => void) => {
          commandListener = cb;
          return () => {
            commandListener = null;
          };
        },
        triggerAction: async () => ({ ok: true }),
      },
    };
    mock.module('@/client/lilka/service', () => ({
      trpc: {
        ambientCaptureRouter: {
          startMeeting: {
            useMutation: () => ({
              mutateAsync: async (input: Record<string, unknown>) => {
                startMeetingCalls.push(input);
                return { active: true };
              },
              isPending: false,
            }),
          },
          stopMeeting: { useMutation: () => ({ mutateAsync: async () => undefined, isPending: false }) },
          dismissMeetingOffer: { useMutation: () => ({ mutateAsync: async () => undefined, isPending: false }) },
          neverOfferForProvider: { useMutation: () => ({ mutateAsync: async () => undefined, isPending: false }) },
          keepRecordingAfterCallEnd: {
            useMutation: () => ({
              mutateAsync: async () => {
                keepRecordingCalls.push(1);
                return { ok: true };
              },
              isPending: false,
            }),
          },
          assignCaptureProject: { useMutation: () => ({ mutateAsync: async () => undefined, isPending: false }) },
          assignMeetingProject: { useMutation: () => ({ mutateAsync: async () => undefined, isPending: false }) },
        },
        projectRouter: {
          queryProjects: {
            useQuery: () => ({ data: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Lilka Core' }] }),
          },
        },
      },
    }));

    const [{ createRoot }, { FloatingBarApp }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/ambient-capture/FloatingBarApp'),
    ]);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(<FloatingBarApp />);
      });
      expect(container.textContent).toContain('Reunião detectada · Google Meet');
      expect(container.textContent).toContain('Weekly Sync');

      const recordBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Gravar') as HTMLButtonElement;
      expect(recordBtn).toBeTruthy();
      await act(async () => recordBtn.click());
      expect(startMeetingCalls).toEqual([
        {
          projectId: '11111111-1111-4111-8111-111111111111',
          offerId: 'offer-1',
          providerKey: 'meet.google.com',
          automatic: false,
          scope: {
            mode: 'app',
            label: 'Google Meet',
            bundleId: 'company.thebrowser.dia',
            pid: 321,
            windowTitle: 'Weekly Sync',
          },
        },
      ]);

      await act(async () => {
        stateListener?.({ mode: 'meeting_recording', detail: { projectName: 'Lilka Core', scopeLabel: 'Google Meet' } });
        commandListener?.({ command: 'meeting-call-ended' });
      });
      expect(container.textContent).toContain('Fim (10s)');
      const keepBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Continuar') as HTMLButtonElement;
      expect(keepBtn).toBeTruthy();
      await act(async () => keepBtn.click());
      expect(keepRecordingCalls).toHaveLength(1);
    } finally {
      await act(async () => root.unmount());
      await browser.happyDOM.close();
    }
  });
});
