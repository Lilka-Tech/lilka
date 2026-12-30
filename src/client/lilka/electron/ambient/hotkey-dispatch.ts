/**
 * Canonical contract between Rust `hotkey_tap.rs` emitted actions and Electron Main dispatch.
 * Every action string emitted by `HotkeyStateMachine::on_key_event` / `poll_hold_tick`
 * MUST map explicitly here.
 */

export type NormalizedHotkeyCommand =
  | 'dictationStart'
  | 'dictationStartRaw'
  | 'dictationStop'
  | 'dictationCancel'
  | 'annotateStart'
  | 'annotateStop'
  | 'annotateCancel'
  | 'annotateDrawStart'
  | 'annotateDrawEnd'
  | 'meetingToggle'
  | 'pasteLast'
  | 'handoffToggle'
  | 'handoffPttStart'
  | 'handoffPttStop'
  | 'handoffPttToggle'
  | 'handoffInterruptTurn'
  | 'handoffStop'
  | 'ignore';

const RUST_TO_COMMAND = new Map<string, NormalizedHotkeyCommand>([
  ['dictation_start', 'dictationStart'],
  ['dictation_start_raw', 'dictationStartRaw'],
  ['dictation_stop', 'dictationStop'],
  ['cancel', 'dictationCancel'],
  ['dictation_cancel_short', 'dictationCancel'],
  ['annotate_start', 'annotateStart'],
  ['annotate_stop', 'annotateStop'],
  ['annotate_cancel', 'annotateCancel'],
  ['annotate_draw_start', 'annotateDrawStart'],
  ['annotate_draw_end', 'annotateDrawEnd'],
  ['meeting_toggle', 'meetingToggle'],
  ['paste_last', 'pasteLast'],
  ['handoff_toggle', 'handoffToggle'],
  ['handoff_ptt_start', 'handoffPttStart'],
  ['handoff_ptt_stop', 'handoffPttStop'],
  ['handoff_ptt_toggle', 'handoffPttToggle'],
  ['handoff_interrupt_turn', 'handoffInterruptTurn'],
  ['handoff_stop', 'handoffStop'],
  ['annotate_key_down', 'ignore'],
  ['noop', 'ignore'],
]);

export const KNOWN_RUST_HOTKEY_ACTIONS = Array.from(RUST_TO_COMMAND.keys());

export function mapRustHotkeyAction(action: string): NormalizedHotkeyCommand | null {
  return RUST_TO_COMMAND.get(action) ?? null;
}
