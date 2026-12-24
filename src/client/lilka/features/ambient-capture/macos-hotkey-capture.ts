import type { HotkeyBinding } from '@/shared/models/ambient-capture.schema';

interface MacKeyEntry {
  readonly keyCode: number;
  readonly label: string;
  readonly isFunctionKey?: boolean;
}

const MAC_KEYCODE_BY_DOM_CODE = new Map<string, MacKeyEntry>([
  ['KeyA', { keyCode: 0x00, label: 'A' }],
  ['KeyS', { keyCode: 0x01, label: 'S' }],
  ['KeyD', { keyCode: 0x02, label: 'D' }],
  ['KeyF', { keyCode: 0x03, label: 'F' }],
  ['KeyH', { keyCode: 0x04, label: 'H' }],
  ['KeyG', { keyCode: 0x05, label: 'G' }],
  ['KeyZ', { keyCode: 0x06, label: 'Z' }],
  ['KeyX', { keyCode: 0x07, label: 'X' }],
  ['KeyC', { keyCode: 0x08, label: 'C' }],
  ['KeyV', { keyCode: 0x09, label: 'V' }],
  ['KeyB', { keyCode: 0x0b, label: 'B' }],
  ['KeyQ', { keyCode: 0x0c, label: 'Q' }],
  ['KeyW', { keyCode: 0x0d, label: 'W' }],
  ['KeyE', { keyCode: 0x0e, label: 'E' }],
  ['KeyR', { keyCode: 0x0f, label: 'R' }],
  ['KeyY', { keyCode: 0x10, label: 'Y' }],
  ['KeyT', { keyCode: 0x11, label: 'T' }],
  ['Digit1', { keyCode: 0x12, label: '1' }],
  ['Digit2', { keyCode: 0x13, label: '2' }],
  ['Digit3', { keyCode: 0x14, label: '3' }],
  ['Digit4', { keyCode: 0x15, label: '4' }],
  ['Digit6', { keyCode: 0x16, label: '6' }],
  ['Digit5', { keyCode: 0x17, label: '5' }],
  ['Equal', { keyCode: 0x18, label: '=' }],
  ['Digit9', { keyCode: 0x19, label: '9' }],
  ['Digit7', { keyCode: 0x1a, label: '7' }],
  ['Minus', { keyCode: 0x1b, label: '-' }],
  ['Digit8', { keyCode: 0x1c, label: '8' }],
  ['Digit0', { keyCode: 0x1d, label: '0' }],
  ['BracketRight', { keyCode: 0x1e, label: ']' }],
  ['KeyO', { keyCode: 0x1f, label: 'O' }],
  ['KeyU', { keyCode: 0x20, label: 'U' }],
  ['BracketLeft', { keyCode: 0x21, label: '[' }],
  ['KeyI', { keyCode: 0x22, label: 'I' }],
  ['KeyP', { keyCode: 0x23, label: 'P' }],
  ['Enter', { keyCode: 0x24, label: '↩' }],
  ['KeyL', { keyCode: 0x25, label: 'L' }],
  ['KeyJ', { keyCode: 0x26, label: 'J' }],
  ['Quote', { keyCode: 0x27, label: "'" }],
  ['KeyK', { keyCode: 0x28, label: 'K' }],
  ['Semicolon', { keyCode: 0x29, label: ';' }],
  ['Backslash', { keyCode: 0x2a, label: '\\' }],
  ['Comma', { keyCode: 0x2b, label: ',' }],
  ['Slash', { keyCode: 0x2c, label: '/' }],
  ['KeyN', { keyCode: 0x2d, label: 'N' }],
  ['KeyM', { keyCode: 0x2e, label: 'M' }],
  ['Period', { keyCode: 0x2f, label: '.' }],
  ['Tab', { keyCode: 0x30, label: '⇥' }],
  ['Space', { keyCode: 0x31, label: 'Space' }],
  ['Backquote', { keyCode: 0x32, label: '`' }],
  ['Backspace', { keyCode: 0x33, label: '⌫' }],
  ['F5', { keyCode: 0x60, label: 'F5', isFunctionKey: true }],
  ['F6', { keyCode: 0x61, label: 'F6', isFunctionKey: true }],
  ['F7', { keyCode: 0x62, label: 'F7', isFunctionKey: true }],
  ['F3', { keyCode: 0x63, label: 'F3', isFunctionKey: true }],
  ['F8', { keyCode: 0x64, label: 'F8', isFunctionKey: true }],
  ['F9', { keyCode: 0x65, label: 'F9', isFunctionKey: true }],
  ['F11', { keyCode: 0x67, label: 'F11', isFunctionKey: true }],
  ['F10', { keyCode: 0x6d, label: 'F10', isFunctionKey: true }],
  ['F12', { keyCode: 0x6f, label: 'F12', isFunctionKey: true }],
  ['F4', { keyCode: 0x76, label: 'F4', isFunctionKey: true }],
  ['F2', { keyCode: 0x78, label: 'F2', isFunctionKey: true }],
  ['F1', { keyCode: 0x7a, label: 'F1', isFunctionKey: true }],
  ['ArrowLeft', { keyCode: 0x7b, label: '←' }],
  ['ArrowRight', { keyCode: 0x7c, label: '→' }],
  ['ArrowDown', { keyCode: 0x7d, label: '↓' }],
  ['ArrowUp', { keyCode: 0x7e, label: '↑' }],
]);

const MODIFIER_ONLY_CODES = new Set(['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight', 'CapsLock']);

export interface HotkeyKeyboardEventLike {
  readonly code: string;
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
}

export type HotkeyCaptureOutcome =
  | { readonly status: 'cancel' }
  | { readonly status: 'pending'; readonly preview: string }
  | { readonly status: 'invalid'; readonly reason: 'require_modifier' | 'unsupported_key' }
  | { readonly status: 'captured'; readonly binding: HotkeyBinding };

export function formatMacModifierGlyphs(mods: { control: boolean; option: boolean; shift: boolean; command: boolean }): string {
  return `${mods.control ? '⌃' : ''}${mods.option ? '⌥' : ''}${mods.shift ? '⇧' : ''}${mods.command ? '⌘' : ''}`;
}

export function formatHotkeyDisplayLabel(binding: Pick<HotkeyBinding, 'control' | 'option' | 'shift' | 'command' | 'displayLabel'>, keyLabel: string): string {
  const glyphs = formatMacModifierGlyphs(binding);
  return glyphs ? `${glyphs} ${keyLabel}` : keyLabel;
}

export function captureHotkeyFromKeyboardEvent(event: HotkeyKeyboardEventLike): HotkeyCaptureOutcome {
  if (event.code === 'Escape' || event.key === 'Escape') {
    return { status: 'cancel' };
  }

  const mods = {
    control: event.ctrlKey,
    option: event.altKey,
    shift: event.shiftKey,
    command: event.metaKey,
  };

  if (MODIFIER_ONLY_CODES.has(event.code)) {
    const glyphs = formatMacModifierGlyphs(mods);
    return { status: 'pending', preview: glyphs ? `${glyphs} …` : '' };
  }

  const mapped = MAC_KEYCODE_BY_DOM_CODE.get(event.code);
  if (!mapped) {
    return { status: 'invalid', reason: 'unsupported_key' };
  }

  const hasPrimaryModifier = mods.command || mods.option || mods.control;
  if (!mapped.isFunctionKey && !hasPrimaryModifier) {
    return { status: 'invalid', reason: 'require_modifier' };
  }

  return {
    status: 'captured',
    binding: {
      keyCode: mapped.keyCode,
      command: mods.command,
      option: mods.option,
      control: mods.control,
      shift: mods.shift,
      displayLabel: formatHotkeyDisplayLabel(mods, mapped.label),
    },
  };
}
