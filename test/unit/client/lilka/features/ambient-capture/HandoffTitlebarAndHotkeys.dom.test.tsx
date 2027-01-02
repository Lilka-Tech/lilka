import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import {
  buildBindingFromNativeCapture,
  captureHotkeyFromKeyboardEvent,
  formatHotkeyShortcutBadge,
} from '@/client/lilka/features/ambient-capture/macos-hotkey-capture';
import { DEFAULT_AMBIENT_CAPTURE_CONFIG } from '@/shared/models/ambient-capture.schema';

let nativeCaptureListener: ((ev: Record<string, unknown>) => void) | null = null;
const triggeredActions: string[] = [];
const savedConfigPatches: Array<Record<string, unknown>> = [];
const savedMeetingPolicies: Array<{ providerKey: string; policy: string | null }> = [];
let mockLiveState: { mode: string; detail?: Record<string, unknown> } = { mode: 'idle' };

const mockTrpc = {
  useUtils: () => ({
    ambientCaptureRouter: {
      getConfig: { invalidate: async () => undefined },
    },
    handoffRouter: {
      getConfig: { invalidate: async () => undefined },
      previewTopology: { invalidate: async () => undefined },
    },
    modelRouter: { queryModels: { invalidate: async () => undefined } },
    userSettingsRouter: { queryUserSettings: { invalidate: async () => undefined } },
    knowledgeLabsRouter: {
      getEmbeddingSettings: { invalidate: async () => undefined },
      getProjectIndexStatus: { invalidate: async () => undefined },
    },
  }),
  ambientCaptureRouter: {
    getConfig: {
      useQuery: () => ({ data: DEFAULT_AMBIENT_CAPTURE_CONFIG, isLoading: false, isError: false }),
    },
    updateConfig: {
      useMutation: (opts?: { onSuccess?: () => void }) => ({
        mutate: (patch: Record<string, unknown>) => {
          savedConfigPatches.push(patch);
          opts?.onSuccess?.();
        },
        isPending: false,
      }),
    },
    listAudioInputs: {
      useQuery: () => ({ data: [] }),
    },
    getCleanupCapabilities: {
      useQuery: () => ({ data: { appleIntelligence: { available: false, code: 'unavailable' } } }),
    },
    getPermissions: {
      useQuery: () => ({ data: { accessibility: true, screenRecording: true, systemAudioSupported: true }, refetch: async () => undefined }),
    },
    getGlobalModelSlots: {
      useQuery: () => ({ data: {} }),
    },
    openSystemSettingsPane: {
      useMutation: () => ({ mutate: () => undefined }),
    },
    setMeetingPolicy: {
      useMutation: (opts?: { onSuccess?: () => void }) => ({
        mutate: (input: { providerKey: string; policy: string | null }) => {
          savedMeetingPolicies.push(input);
          opts?.onSuccess?.();
        },
      }),
    },
  },
  projectRouter: {
    queryProjects: {
      useQuery: () => ({
        data: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Lilka Core' }],
      }),
    },
  },
  handoffRouter: {
    getConfig: { useQuery: () => ({ data: DEFAULT_AMBIENT_CAPTURE_CONFIG.handoff, isLoading: false }) },
    previewTopology: { useQuery: () => ({ data: undefined }) },
    updateConfig: { useMutation: () => ({ mutate: () => undefined }) },
    probeDesktopControl: { useMutation: () => ({ mutate: () => undefined, isPending: false }) },
  },
  modelRouter: {
    queryModels: { useQuery: () => ({ data: [] }) },
    listLocalModels: { useQuery: () => ({ data: { ollamaAvailable: false, models: [] }, isLoading: false, refetch: async () => undefined }) },
    downloadLocalModel: { useMutation: () => ({ mutate: () => undefined, isPending: false }) },
    cancelLocalModelDownload: { useMutation: () => ({ mutate: () => undefined, isPending: false }) },
    activateLocalModel: { useMutation: () => ({ mutate: () => undefined, isPending: false }) },
    deleteLocalModel: { useMutation: () => ({ mutate: () => undefined, isPending: false }) },
  },
  providerRouter: { queryProviders: { useQuery: () => ({ data: [] }) } },
  userSettingsRouter: {
    queryUserSettings: {
      useQuery: () => ({ data: { id: 'settings', transcriptionModelId: null, transcriptionCredentialId: null, transcriptionLanguage: null } }),
    },
    updateUserSettings: { useMutation: () => ({ mutate: () => undefined, isPending: false, isError: false, isSuccess: false }) },
  },
  mcpRouter: { queryMcps: { useQuery: () => ({ data: [] }) } },
};

mock.module('@/client/lilka/service', () => ({ trpc: mockTrpc }));

const mountedRoots: Array<{ root: Root; host: HTMLElement }> = [];
let happyWindow: Window | null = null;

beforeEach(() => {
  nativeCaptureListener = null;
  triggeredActions.length = 0;
  savedConfigPatches.length = 0;
  savedMeetingPolicies.length = 0;
  mockLiveState = { mode: 'idle' };
  happyWindow = new Window();
  (happyWindow as unknown as { electronAPI?: unknown }).electronAPI = {
    isElectron: true,
    ambient: {
      getState: async () => mockLiveState,
      onFloatingState: () => () => undefined,
      onHotkeyCaptured: (cb: (ev: Record<string, unknown>) => void) => {
        nativeCaptureListener = cb;
        return () => {
          if (nativeCaptureListener === cb) nativeCaptureListener = null;
        };
      },
      triggerAction: async (action: string) => {
        triggeredActions.push(action);
        return { ok: true };
      },
      syncConfig: async () => ({ ok: true }),
    },
  };
  Object.assign(globalThis, {
    window: happyWindow,
    document: happyWindow.document,
    navigator: happyWindow.navigator,
    HTMLElement: happyWindow.HTMLElement,
    Node: happyWindow.Node,
    SVGElement: happyWindow.SVGElement,
    KeyboardEvent: happyWindow.KeyboardEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

afterEach(async () => {
  for (const { root, host } of mountedRoots.splice(0)) {
    await act(async () => root.unmount());
    host.remove();
  }
  happyWindow?.happyDOM.abort();
  happyWindow = null;
});

describe('captureHotkeyFromKeyboardEvent', () => {
  it('captures any key without modifier requirement, standalone modifiers as pending, combos, native events, and Escape cancel', () => {
    expect(captureHotkeyFromKeyboardEvent({ code: 'Escape', key: 'Escape', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false })).toEqual({
      status: 'cancel',
    });

    expect(captureHotkeyFromKeyboardEvent({ code: 'AltRight', key: 'Alt', ctrlKey: false, altKey: true, shiftKey: false, metaKey: false }, 'hold')).toEqual({
      status: 'pending',
      preview: 'Right ⌥',
      pendingBinding: {
        keyCode: 0x3d,
        command: false,
        option: false,
        control: false,
        shift: false,
        fn: false,
        trigger: 'hold',
        displayLabel: 'Right ⌥',
      },
    });

    expect(captureHotkeyFromKeyboardEvent({ code: 'KeyK', key: 'k', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, 'double_tap')).toEqual({
      status: 'captured',
      binding: {
        keyCode: 0x28,
        command: false,
        option: false,
        control: false,
        shift: false,
        fn: false,
        trigger: 'double_tap',
        displayLabel: 'K',
      },
    });

    expect(captureHotkeyFromKeyboardEvent({ code: 'KeyK', key: 'k', ctrlKey: false, altKey: false, shiftKey: true, metaKey: true })).toEqual({
      status: 'captured',
      binding: {
        keyCode: 0x28,
        command: true,
        option: false,
        control: false,
        shift: true,
        fn: false,
        trigger: 'tap',
        displayLabel: '⇧⌘ K',
      },
    });

    expect(captureHotkeyFromKeyboardEvent({ code: 'F8', key: 'F8', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false })).toEqual({
      status: 'captured',
      binding: {
        keyCode: 0x64,
        command: false,
        option: false,
        control: false,
        shift: false,
        fn: false,
        trigger: 'tap',
        displayLabel: 'F8',
      },
    });

    const nativeFn = buildBindingFromNativeCapture(
      { keyCode: 0x3f, command: false, option: false, control: false, shift: false, fn: true, isModifierOnly: true, cancelled: false },
      'hold',
    );
    expect(nativeFn).toEqual({
      status: 'captured',
      binding: {
        keyCode: 0x3f,
        command: false,
        option: false,
        control: false,
        shift: false,
        fn: false,
        trigger: 'hold',
        displayLabel: 'Fn',
      },
    });

    expect(
      formatHotkeyShortcutBadge({
        keyCode: 0x3f,
        command: false,
        option: false,
        control: false,
        shift: false,
        fn: false,
        trigger: 'double_tap',
        displayLabel: 'Fn',
      }),
    ).toBe('2× Fn');
  });
});

describe('HandoffTitlebarMenu', () => {
  it('opens a dropdown with Transcrição, Handoff, Anotate, and Reuniões and dispatches start/stop actions', async () => {
    const [{ createRoot }, { HandoffTitlebarMenu }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/ambient-capture/HandoffTitlebarMenu'),
    ]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    await act(async () => root.render(createElement(MemoryRouter, null, createElement(HandoffTitlebarMenu))));

    const trigger = host.querySelector<HTMLButtonElement>('[data-testid="titlebar-handoff-trigger"]');
    expect(trigger).not.toBeNull();

    await act(async () => trigger!.click());
    const menu = document.body.querySelector('[data-testid="titlebar-handoff-menu"]');
    expect(menu).not.toBeNull();

    const transcribeItem = menu?.querySelector<HTMLButtonElement>('[data-testid="handoff-titlebar-item-transcribe"]');
    const handoffItem = menu?.querySelector<HTMLButtonElement>('[data-testid="handoff-titlebar-item-handoff"]');
    const annotateItem = menu?.querySelector<HTMLButtonElement>('[data-testid="handoff-titlebar-item-annotate"]');
    const meetingItem = menu?.querySelector<HTMLButtonElement>('[data-testid="handoff-titlebar-item-meeting"]');
    expect(transcribeItem).not.toBeNull();
    expect(handoffItem).not.toBeNull();
    expect(annotateItem).not.toBeNull();
    expect(meetingItem).not.toBeNull();
    expect(menu?.querySelector('[data-testid="handoff-titlebar-settings"]')).toBeNull();
    expect(menu?.querySelectorAll('[role="menuitem"]')).toHaveLength(4);

    await act(async () => transcribeItem!.click());
    expect(triggeredActions).toContain('dictation_start');

    await act(async () => trigger!.click());
    await act(async () => document.body.querySelector<HTMLButtonElement>('[data-testid="handoff-titlebar-item-handoff"]')!.click());
    expect(triggeredActions).toContain('handoff_start');

    await act(async () => trigger!.click());
    await act(async () => document.body.querySelector<HTMLButtonElement>('[data-testid="handoff-titlebar-item-annotate"]')!.click());
    expect(triggeredActions).toContain('annotate_start');

    await act(async () => trigger!.click());
    await act(async () => document.body.querySelector<HTMLButtonElement>('[data-testid="handoff-titlebar-item-meeting"]')!.click());
    expect(triggeredActions).toContain('meeting_start');
  });
});

describe('AmbientCaptureSettingsSection custom shortcut recorder', () => {
  it('enters capture mode when clicking Configurar, pauses native tap, saves pressed key combo, and resumes tap', async () => {
    const [{ createRoot }, { AmbientCaptureSettingsSection }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/ambient-capture/AmbientCaptureSettingsSection'),
    ]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    await act(async () => root.render(createElement(MemoryRouter, null, createElement(AmbientCaptureSettingsSection))));

    // Handoff shortcut lives directly in the Handoff tab
    const configureBtn = host.querySelector<HTMLButtonElement>('[data-testid="hotkey-configure-handoff"]');
    expect(configureBtn).not.toBeNull();
    await act(async () => configureBtn!.click());

    expect(triggeredActions).toContain('hotkey_capture_start');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK', key: 'k', metaKey: true, shiftKey: true, bubbles: true }));
    });

    expect(savedConfigPatches).toHaveLength(1);
    expect(savedConfigPatches[0]).toMatchObject({
      handoff: {
        hotkey: {
          keyCode: 0x28,
          command: true,
          option: false,
          control: false,
          shift: true,
          fn: false,
          trigger: 'tap',
          displayLabel: '⇧⌘ K',
        },
      },
    });
    expect(triggeredActions).toContain('hotkey_capture_end');

    // Change gesture for Handoff shortcut to double_tap
    const doubleTapBtn = host.querySelector<HTMLButtonElement>('[data-testid="hotkey-trigger-handoff-double_tap"]');
    expect(doubleTapBtn).not.toBeNull();
    await act(async () => doubleTapBtn!.click());
    expect(savedConfigPatches[1]).toMatchObject({
      handoff: { hotkey: { trigger: 'double_tap' } },
    });

    // Dedicated Handoff voice shortcut captures standalone modifier via native capture event with default trigger = hold
    const voiceConfigureBtn = host.querySelector<HTMLButtonElement>('[data-testid="hotkey-configure-handoffVoice"]');
    expect(voiceConfigureBtn).not.toBeNull();
    await act(async () => voiceConfigureBtn!.click());
    expect(nativeCaptureListener).not.toBeNull();
    await act(async () => {
      nativeCaptureListener!({
        keyCode: 0x3d,
        command: false,
        option: true,
        control: false,
        shift: false,
        fn: false,
        isModifierOnly: true,
        cancelled: false,
      });
    });
    expect(savedConfigPatches[2]).toMatchObject({
      handoff: {
        voiceHotkey: {
          keyCode: 0x3d,
          option: false,
          trigger: 'hold',
          displayLabel: 'Right ⌥',
        },
      },
    });

    // Switch to Transcription tab: bare key is now accepted, and standalone modifier commits on keyup
    const transcriptionTab = host.querySelector<HTMLButtonElement>('[data-testid="handoff-settings-tab-transcription"]');
    expect(transcriptionTab).not.toBeNull();
    await act(async () => transcriptionTab!.click());

    const dictationConfigureBtn = host.querySelector<HTMLButtonElement>('[data-testid="hotkey-configure-dictation"]');
    expect(dictationConfigureBtn).not.toBeNull();
    await act(async () => dictationConfigureBtn!.click());
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'AltRight', key: 'Alt', altKey: true, bubbles: true }));
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'AltRight', key: 'Alt', bubbles: true }));
    });
    expect(savedConfigPatches[3]).toMatchObject({
      dictationMode: 'hold',
      dictationHotkey: {
        keyCode: 0x3d,
        trigger: 'hold',
        displayLabel: 'Right ⌥',
      },
    });

    // Escape still cancels capture cleanly
    await act(async () => dictationConfigureBtn!.click());
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
    });
    expect(host.querySelector('[data-testid="hotkey-cancel-dictation"]')).toBeNull();

    // Switch to Annotate tab and clear the Annotate shortcut
    const annotateTab = host.querySelector<HTMLButtonElement>('[data-testid="handoff-settings-tab-annotate"]');
    expect(annotateTab).not.toBeNull();
    await act(async () => annotateTab!.click());

    const clearAnnotateBtn = host.querySelector<HTMLButtonElement>('[data-testid="hotkey-clear-annotate"]');
    expect(clearAnnotateBtn).not.toBeNull();
    await act(async () => clearAnnotateBtn!.click());
    expect(savedConfigPatches[4]).toEqual({ annotateHotkey: null });
  });

  it('exposes the dedicated Reuniões tab with auto/ask detection, default project binding, and monitored apps/browsers', async () => {
    const [{ createRoot }, { AmbientCaptureSettingsSection }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/ambient-capture/AmbientCaptureSettingsSection'),
    ]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    await act(async () => root.render(createElement(MemoryRouter, null, createElement(AmbientCaptureSettingsSection, { initialTab: 'meetings' }))));

    expect(host.querySelector('[data-testid="hotkey-row-meeting"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="meeting-provider-row-meet.google.com"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="meeting-provider-row-us.zoom.xos"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="meeting-provider-row-com.tinyspeck.slackmacgap"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="meeting-provider-row-com.microsoft.teams2"]')).not.toBeNull();

    const askModeRadio = host.querySelector<HTMLInputElement>('[data-testid="meeting-mode-ask"]');
    expect(askModeRadio).not.toBeNull();
    await act(async () => askModeRadio!.click());
    expect(savedConfigPatches).toContainEqual({ meetingDetectionMode: 'ask' });

    const projectSelect = host.querySelector<HTMLSelectElement>('[data-testid="meeting-default-project-select"]');
    expect(projectSelect).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
      setter?.call(projectSelect, '11111111-1111-4111-8111-111111111111');
      projectSelect!.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    expect(savedConfigPatches).toContainEqual({ defaultMeetingProjectId: '11111111-1111-4111-8111-111111111111' });

    const zoomPolicySelect = host.querySelector<HTMLSelectElement>('[data-testid="meeting-policy-us.zoom.xos"]');
    expect(zoomPolicySelect).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
      setter?.call(zoomPolicySelect, 'never');
      zoomPolicySelect!.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    expect(savedMeetingPolicies).toEqual([{ providerKey: 'us.zoom.xos', policy: 'never' }]);
  });
});
