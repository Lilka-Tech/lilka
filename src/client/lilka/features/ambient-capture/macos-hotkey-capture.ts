import type { HotkeyBinding, HotkeyTriggerMode } from '@/shared/models/ambient-capture.schema';

interface MacKeyEntry {
  readonly keyCode: number;
  readonly label: string;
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
  ['IntlBackslash', { keyCode: 0x0a, label: '§' }],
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
  ['Escape', { keyCode: 0x35, label: 'Esc' }],
  ['MetaRight', { keyCode: 0x36, label: 'Right ⌘' }],
  ['MetaLeft', { keyCode: 0x37, label: 'Left ⌘' }],
  ['ShiftLeft', { keyCode: 0x38, label: 'Left ⇧' }],
  ['CapsLock', { keyCode: 0x39, label: '⇪' }],
  ['AltLeft', { keyCode: 0x3a, label: 'Left ⌥' }],
  ['ControlLeft', { keyCode: 0x3b, label: 'Left ⌃' }],
  ['ShiftRight', { keyCode: 0x3c, label: 'Right ⇧' }],
  ['AltRight', { keyCode: 0x3d, label: 'Right ⌥' }],
  ['ControlRight', { keyCode: 0x3e, label: 'Right ⌃' }],
  ['Fn', { keyCode: 0x3f, label: 'Fn' }],
  ['F17', { keyCode: 0x40, label: 'F17' }],
  ['NumpadDecimal', { keyCode: 0x41, label: 'Num .' }],
  ['NumpadMultiply', { keyCode: 0x43, label: 'Num *' }],
  ['NumpadAdd', { keyCode: 0x45, label: 'Num +' }],
  ['NumLock', { keyCode: 0x47, label: 'Clear' }],
  ['NumpadDivide', { keyCode: 0x4b, label: 'Num /' }],
  ['NumpadEnter', { keyCode: 0x4c, label: 'Num ↩' }],
  ['NumpadSubtract', { keyCode: 0x4e, label: 'Num -' }],
  ['F18', { keyCode: 0x4f, label: 'F18' }],
  ['F19', { keyCode: 0x50, label: 'F19' }],
  ['NumpadEqual', { keyCode: 0x51, label: 'Num =' }],
  ['Numpad0', { keyCode: 0x52, label: 'Num 0' }],
  ['Numpad1', { keyCode: 0x53, label: 'Num 1' }],
  ['Numpad2', { keyCode: 0x54, label: 'Num 2' }],
  ['Numpad3', { keyCode: 0x55, label: 'Num 3' }],
  ['Numpad4', { keyCode: 0x56, label: 'Num 4' }],
  ['Numpad5', { keyCode: 0x57, label: 'Num 5' }],
  ['Numpad6', { keyCode: 0x58, label: 'Num 6' }],
  ['Numpad7', { keyCode: 0x59, label: 'Num 7' }],
  ['F20', { keyCode: 0x5a, label: 'F20' }],
  ['Numpad8', { keyCode: 0x5b, label: 'Num 8' }],
  ['Numpad9', { keyCode: 0x5c, label: 'Num 9' }],
  ['F5', { keyCode: 0x60, label: 'F5' }],
  ['F6', { keyCode: 0x61, label: 'F6' }],
  ['F7', { keyCode: 0x62, label: 'F7' }],
  ['F3', { keyCode: 0x63, label: 'F3' }],
  ['F8', { keyCode: 0x64, label: 'F8' }],
  ['F9', { keyCode: 0x65, label: 'F9' }],
  ['F11', { keyCode: 0x67, label: 'F11' }],
  ['F13', { keyCode: 0x69, label: 'F13' }],
  ['F16', { keyCode: 0x6a, label: 'F16' }],
  ['F14', { keyCode: 0x6b, label: 'F14' }],
  ['F10', { keyCode: 0x6d, label: 'F10' }],
  ['F12', { keyCode: 0x6f, label: 'F12' }],
  ['F15', { keyCode: 0x71, label: 'F15' }],
  ['Help', { keyCode: 0x72, label: 'Help' }],
  ['Insert', { keyCode: 0x72, label: 'Help' }],
  ['Home', { keyCode: 0x73, label: '↖' }],
  ['PageUp', { keyCode: 0x74, label: 'PgUp' }],
  ['Delete', { keyCode: 0x75, label: '⌦' }],
  ['F4', { keyCode: 0x76, label: 'F4' }],
  ['End', { keyCode: 0x77, label: '↘' }],
  ['F2', { keyCode: 0x78, label: 'F2' }],
  ['PageDown', { keyCode: 0x79, label: 'PgDn' }],
  ['F1', { keyCode: 0x7a, label: 'F1' }],
  ['ArrowLeft', { keyCode: 0x7b, label: '←' }],
  ['ArrowRight', { keyCode: 0x7c, label: '→' }],
  ['ArrowDown', { keyCode: 0x7d, label: '↓' }],
  ['ArrowUp', { keyCode: 0x7e, label: '↑' }],
]);

const MAC_KEY_LABEL_BY_KEYCODE = new Map<number, string>(Array.from(MAC_KEYCODE_BY_DOM_CODE.values()).map((entry) => [entry.keyCode, entry.label]));

const MODIFIER_KEY_CODES = new Set([0x36, 0x37, 0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3d, 0x3e, 0x3f]);

const MODIFIER_ONLY_CODES = new Set([
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'ShiftLeft',
  'ShiftRight',
  'MetaLeft',
  'MetaRight',
  'CapsLock',
  'Fn',
]);

export function isModifierKeyCode(keyCode: number): boolean {
  return MODIFIER_KEY_CODES.has(keyCode);
}

export interface HotkeyKeyboardEventLike {
  readonly code: string;
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  readonly fnKey?: boolean;
}

export interface NativeCapturedHotkeyEvent {
  readonly keyCode: number;
  readonly command: boolean;
  readonly option: boolean;
  readonly control: boolean;
  readonly shift: boolean;
  readonly fn: boolean;
  readonly isModifierOnly: boolean;
  readonly cancelled: boolean;
}

export type HotkeyCaptureOutcome =
  | { readonly status: 'cancel' }
  | { readonly status: 'pending'; readonly preview: string; readonly pendingBinding: HotkeyBinding }
  | { readonly status: 'invalid'; readonly reason: 'unsupported_key' }
  | { readonly status: 'captured'; readonly binding: HotkeyBinding };

const OWN_MODIFIER_BY_KEYCODE = new Map<number, 'command' | 'option' | 'control' | 'shift' | 'fn'>([
  [0x36, 'command'],
  [0x37, 'command'],
  [0x38, 'shift'],
  [0x3a, 'option'],
  [0x3b, 'control'],
  [0x3c, 'shift'],
  [0x3d, 'option'],
  [0x3e, 'control'],
  [0x3f, 'fn'],
]);

function stripOwnModifier(keyCode: number, mods: { control: boolean; option: boolean; shift: boolean; command: boolean; fn: boolean }) {
  const own = OWN_MODIFIER_BY_KEYCODE.get(keyCode);
  return own ? { ...mods, [own]: false } : mods;
}

export function formatMacModifierGlyphs(mods: { control: boolean; option: boolean; shift: boolean; command: boolean; fn?: boolean }): string {
  return `${mods.fn ? '🌐' : ''}${mods.control ? '⌃' : ''}${mods.option ? '⌥' : ''}${mods.shift ? '⇧' : ''}${mods.command ? '⌘' : ''}`;
}

export function formatMacKeyCodeLabel(keyCode: number): string {
  return MAC_KEY_LABEL_BY_KEYCODE.get(keyCode) ?? `Key 0x${keyCode.toString(16).toUpperCase().padStart(2, '0')}`;
}

export function formatHotkeyDisplayLabel(
  binding: Pick<HotkeyBinding, 'control' | 'option' | 'shift' | 'command' | 'fn' | 'displayLabel'>,
  keyLabel: string,
): string {
  const glyphs = formatMacModifierGlyphs(binding);
  return glyphs ? `${glyphs} ${keyLabel}` : keyLabel;
}

export function formatHotkeyShortcutBadge(binding: HotkeyBinding | null | undefined): string | null {
  if (!binding) return null;
  const base = binding.displayLabel ?? formatHotkeyDisplayLabel(binding, formatMacKeyCodeLabel(binding.keyCode));
  return binding.trigger === 'double_tap' ? `2× ${base}` : base;
}

export function captureHotkeyFromKeyboardEvent(event: HotkeyKeyboardEventLike, defaultTrigger: HotkeyTriggerMode = 'tap'): HotkeyCaptureOutcome {
  const mods = {
    control: event.ctrlKey,
    option: event.altKey,
    shift: event.shiftKey,
    command: event.metaKey,
    fn: Boolean(event.fnKey),
  };
  const hasAnyModifier = mods.control || mods.option || mods.shift || mods.command || mods.fn;

  if ((event.code === 'Escape' || event.key === 'Escape') && !hasAnyModifier) {
    return { status: 'cancel' };
  }

  const mapped = MAC_KEYCODE_BY_DOM_CODE.get(event.code);
  if (!mapped) {
    return { status: 'invalid', reason: 'unsupported_key' };
  }

  if (MODIFIER_ONLY_CODES.has(event.code)) {
    const otherMods = stripOwnModifier(mapped.keyCode, mods);
    const displayLabel = formatHotkeyDisplayLabel(otherMods, mapped.label);
    return {
      status: 'pending',
      preview: displayLabel,
      pendingBinding: {
        keyCode: mapped.keyCode,
        command: otherMods.command,
        option: otherMods.option,
        control: otherMods.control,
        shift: otherMods.shift,
        fn: otherMods.fn,
        trigger: defaultTrigger,
        displayLabel,
      },
    };
  }

  return {
    status: 'captured',
    binding: {
      keyCode: mapped.keyCode,
      command: mods.command,
      option: mods.option,
      control: mods.control,
      shift: mods.shift,
      fn: mods.fn,
      trigger: defaultTrigger,
      displayLabel: formatHotkeyDisplayLabel(mods, mapped.label),
    },
  };
}

export function buildBindingFromNativeCapture(event: NativeCapturedHotkeyEvent, defaultTrigger: HotkeyTriggerMode = 'tap'): HotkeyCaptureOutcome {
  if (event.cancelled) {
    return { status: 'cancel' };
  }
  const mods = event.isModifierOnly
    ? stripOwnModifier(event.keyCode, {
        command: event.command,
        option: event.option,
        control: event.control,
        shift: event.shift,
        fn: event.fn,
      })
    : {
        command: event.command,
        option: event.option,
        control: event.control,
        shift: event.shift,
        fn: event.fn,
      };
  const keyLabel = formatMacKeyCodeLabel(event.keyCode);
  return {
    status: 'captured',
    binding: {
      keyCode: event.keyCode,
      command: mods.command,
      option: mods.option,
      control: mods.control,
      shift: mods.shift,
      fn: mods.fn,
      trigger: defaultTrigger,
      displayLabel: formatHotkeyDisplayLabel(mods, keyLabel),
    },
  };
}
