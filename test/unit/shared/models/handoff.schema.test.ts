import { describe, expect, it } from 'bun:test';
import { AmbientCaptureConfigSchema, DEFAULT_AMBIENT_CAPTURE_CONFIG } from '@/shared/models/ambient-capture.schema';
import {
  DEFAULT_HANDOFF_CONFIG,
  DEFAULT_HANDOFF_PROTECTED_BUNDLES,
  HandoffClientWsMessageSchema,
  HandoffConfigSchema,
  normalizeHandoffConfig,
} from '@/shared/models/handoff.schema';

describe('handoff.schema', () => {
  it('provides safe defaults for HandoffConfigSchema and integrates into AmbientCaptureConfigSchema', () => {
    const parsed = HandoffConfigSchema.parse({});
    expect(parsed).toEqual(DEFAULT_HANDOFF_CONFIG);
    expect(parsed.enabled).toBe(true);
    expect(parsed.hotkey).toEqual({
      keyCode: 0x31,
      command: false,
      option: false,
      control: true,
      shift: false,
      fn: false,
      trigger: 'tap',
      displayLabel: '⌃ Space',
    });
    expect(parsed.voiceHotkey).toBeNull();
    expect(parsed.voiceInputMode).toBe('vad');
    expect(parsed.outputMode).toBe('text');
    expect(parsed.confirmationPolicy).toBe('strict');
    expect(parsed.protectedBundleIds).toEqual([...DEFAULT_HANDOFF_PROTECTED_BUNDLES]);
    expect(parsed.mcpServerId).toBeNull();
    expect(parsed.mcpCommandOverride).toBeNull();
    expect(parsed.slots).toEqual({
      llm: 'default',
      image: 'default',
      decisions: 'default',
      voiceStt: 'default',
      voiceTts: 'default',
      live: 'default',
    });
    expect(parsed.maxBatchActions).toBe(4);
    expect(parsed.maxStepsPerTurn).toBe(12);
    expect(parsed.vadSilenceMs).toBe(700);
    expect(parsed.sessionRetentionDays).toBe(14);

    // Falls back to defaults when invalid input is normalized
    expect(normalizeHandoffConfig(null)).toEqual(DEFAULT_HANDOFF_CONFIG);
    expect(normalizeHandoffConfig({ outputMode: 'invalid-mode' })).toEqual(DEFAULT_HANDOFF_CONFIG);

    // AmbientCaptureConfigSchema includes handoff without altering existing defaults
    const ambient = AmbientCaptureConfigSchema.parse({});
    expect(ambient).toEqual(DEFAULT_AMBIENT_CAPTURE_CONFIG);
    expect(ambient.handoff).toEqual(DEFAULT_HANDOFF_CONFIG);
    expect(ambient.dictationMode).toBe('hold');
    expect(ambient.dictationHotkey?.trigger).toBe('hold');
    expect(ambient.cleanupMode).toBe('auto');
    expect(ambient.meetingDetectionEnabled).toBe(true);
  });

  it('migrates legacy dictationHotkey without trigger using dictationMode', async () => {
    const { normalizeAmbientCaptureConfig } = await import('@/shared/models/ambient-capture.schema');
    const holdCfg = normalizeAmbientCaptureConfig({
      dictationMode: 'hold',
      dictationHotkey: { keyCode: 0x31, command: false, option: true, control: false, shift: false, displayLabel: '⌥ Space' },
    });
    expect(holdCfg.dictationHotkey?.trigger).toBe('hold');
    expect(holdCfg.dictationHotkey?.fn).toBe(false);

    const toggleCfg = normalizeAmbientCaptureConfig({
      dictationMode: 'toggle',
      dictationHotkey: { keyCode: 0x31, command: false, option: true, control: false, shift: false, displayLabel: '⌥ Space' },
    });
    expect(toggleCfg.dictationHotkey?.trigger).toBe('tap');
  });

  it('accepts custom HandoffConfig overrides including voiceHotkey and double_tap/hold triggers', () => {
    const custom = HandoffConfigSchema.parse({
      enabled: false,
      hotkey: {
        keyCode: 0x3f,
        command: false,
        option: false,
        control: false,
        shift: false,
        fn: false,
        trigger: 'double_tap',
        displayLabel: 'Fn',
      },
      voiceHotkey: {
        keyCode: 0x3d,
        command: false,
        option: false,
        control: false,
        shift: false,
        fn: false,
        trigger: 'hold',
        displayLabel: 'Right ⌥',
      },
      voiceInputMode: 'vad',
      outputMode: 'voice',
      confirmationPolicy: 'balanced',
      mcpServerId: '11111111-1111-4111-8111-111111111111',
      slots: {
        llm: 'disabled',
        decisions: 'typesafe/jev-latest',
        live: 'google/gemini-live-2.5-flash',
      },
      maxBatchActions: 2,
      vadSilenceMs: 600,
    });

    expect(custom.enabled).toBe(false);
    expect(custom.hotkey?.trigger).toBe('double_tap');
    expect(custom.voiceHotkey?.keyCode).toBe(0x3d);
    expect(custom.voiceHotkey?.trigger).toBe('hold');
    expect(custom.voiceInputMode).toBe('vad');
    expect(custom.outputMode).toBe('voice');
    expect(custom.confirmationPolicy).toBe('balanced');
    expect(custom.slots).toEqual({
      llm: 'disabled',
      image: 'default',
      decisions: 'typesafe/jev-latest',
      voiceStt: 'default',
      voiceTts: 'default',
      live: 'google/gemini-live-2.5-flash',
    });

    expect(HandoffConfigSchema.safeParse({ maxBatchActions: 99 }).success).toBe(false);
    expect(HandoffConfigSchema.safeParse({ mcpServerId: 'not-a-uuid' }).success).toBe(false);
  });

  it('validates all HandoffClientWsMessageSchema discriminated union variants', () => {
    expect(
      HandoffClientWsMessageSchema.parse({
        type: 'session.start',
        outputMode: 'silent',
        activeApp: {
          bundleId: 'com.apple.calculator',
          appName: 'Calculator',
          pid: 4242,
        },
      }),
    ).toMatchObject({ type: 'session.start', outputMode: 'silent' });

    expect(HandoffClientWsMessageSchema.parse({ type: 'session.stop' })).toEqual({ type: 'session.stop' });
    expect(
      HandoffClientWsMessageSchema.parse({
        type: 'session.pause',
        reason: 'user_moved_mouse',
      }),
    ).toEqual({
      type: 'session.pause',
      reason: 'user_moved_mouse',
    });
    expect(HandoffClientWsMessageSchema.parse({ type: 'session.resume' })).toEqual({ type: 'session.resume' });
    expect(
      HandoffClientWsMessageSchema.parse({
        type: 'session.set_output_mode',
        outputMode: 'voice',
      }),
    ).toEqual({
      type: 'session.set_output_mode',
      outputMode: 'voice',
    });

    const textMsg = HandoffClientWsMessageSchema.parse({
      type: 'input.text',
      text: 'Click Save',
      inkMarks: [{ shape: 'circle', boxNorm: [0.1, 0.2, 0.3, 0.4], label: 'here' }],
    });
    expect(textMsg.type).toBe('input.text');

    const audioChunk = HandoffClientWsMessageSchema.parse({
      type: 'input.audio_chunk',
      pcm16Base64: 'AAAA',
    });
    expect(audioChunk).toEqual({
      type: 'input.audio_chunk',
      pcm16Base64: 'AAAA',
      sampleRate: 16_000,
      speechEnd: false,
    });

    const sceneChanged = HandoffClientWsMessageSchema.parse({
      type: 'screen.scene_changed',
      frameSeq: 7,
      sceneDiff: 0.35,
      settledMs: 250,
    });
    expect(sceneChanged.type).toBe('screen.scene_changed');

    const interrupt = HandoffClientWsMessageSchema.parse({
      type: 'human.interrupt',
      source: 'mouse',
      timestampMs: 1_700_000_000_000,
    });
    expect(interrupt.type).toBe('human.interrupt');

    const confirm = HandoffClientWsMessageSchema.parse({
      type: 'confirm.decision',
      confirmationId: 'conf-1',
      approved: true,
    });
    expect(confirm.type).toBe('confirm.decision');

    // Invalid payloads fail validation
    expect(HandoffClientWsMessageSchema.safeParse({ type: 'unknown.event' }).success).toBe(false);
    expect(HandoffClientWsMessageSchema.safeParse({ type: 'input.text', text: '' }).success).toBe(false);
    expect(
      HandoffClientWsMessageSchema.safeParse({
        type: 'screen.scene_changed',
        frameSeq: 1,
        sceneDiff: 2.5,
        settledMs: 0,
      }).success,
    ).toBe(false);
    expect(
      HandoffClientWsMessageSchema.safeParse({
        type: 'human.interrupt',
        source: 'keyboard',
      }).success,
    ).toBe(false);
  });
});
