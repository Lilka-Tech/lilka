import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { KNOWN_RUST_HOTKEY_ACTIONS, mapRustHotkeyAction } from '@/client/lilka/electron/ambient/hotkey-dispatch';

describe('Rust <-> Electron hotkey action dispatch contract', () => {
  it('maps every action literal emitted by hotkey_tap.rs explicitly', () => {
    const rustSource = readFileSync(resolve('src/infrastructure/native/ambient-capture/src/hotkey_tap.rs'), 'utf8');
    // Match `Some(("action_name", true))` and `Some("action_name")` inside HotkeyStateMachine.
    const stateMachineBlock = rustSource.slice(rustSource.indexOf('impl HotkeyStateMachine'), rustSource.indexOf('#[cfg(target_os = "macos")]'));
    const emitted = new Set<string>();
    for (const match of stateMachineBlock.matchAll(/Some\(\(?"([a-z_]+)"/g)) {
      const action = match[1];
      if (action) emitted.add(action);
    }

    expect(emitted.size).toBeGreaterThanOrEqual(10);
    for (const action of emitted) {
      expect(mapRustHotkeyAction(action)).not.toBeNull();
      expect(KNOWN_RUST_HOTKEY_ACTIONS).toContain(action);
    }
  });

  it('maps critical dictation, annotate, handoff, and escape actions to canonical commands', () => {
    expect(mapRustHotkeyAction('dictation_start')).toBe('dictationStart');
    expect(mapRustHotkeyAction('dictation_start_raw')).toBe('dictationStartRaw');
    expect(mapRustHotkeyAction('dictation_stop')).toBe('dictationStop');
    expect(mapRustHotkeyAction('cancel')).toBe('dictationCancel');
    expect(mapRustHotkeyAction('dictation_cancel_short')).toBe('dictationCancel');
    expect(mapRustHotkeyAction('annotate_start')).toBe('annotateStart');
    expect(mapRustHotkeyAction('annotate_stop')).toBe('annotateStop');
    expect(mapRustHotkeyAction('annotate_cancel')).toBe('annotateCancel');
    expect(mapRustHotkeyAction('annotate_draw_start')).toBe('annotateDrawStart');
    expect(mapRustHotkeyAction('annotate_draw_end')).toBe('annotateDrawEnd');
    expect(mapRustHotkeyAction('meeting_toggle')).toBe('meetingToggle');
    expect(mapRustHotkeyAction('paste_last')).toBe('pasteLast');
    expect(mapRustHotkeyAction('handoff_toggle')).toBe('handoffToggle');
    expect(mapRustHotkeyAction('handoff_ptt_start')).toBe('handoffPttStart');
    expect(mapRustHotkeyAction('handoff_ptt_stop')).toBe('handoffPttStop');
    expect(mapRustHotkeyAction('handoff_ptt_toggle')).toBe('handoffPttToggle');
    expect(mapRustHotkeyAction('handoff_interrupt_turn')).toBe('handoffInterruptTurn');
    expect(mapRustHotkeyAction('handoff_stop')).toBe('handoffStop');
    expect(mapRustHotkeyAction('annotate_key_down')).toBe('ignore');
    expect(mapRustHotkeyAction('noop')).toBe('ignore');
    expect(mapRustHotkeyAction('unknown_action')).toBeNull();
  });
});
