/**
 * Role normalization shared by the macOS (AX) and Windows (UIA) accessibility
 * providers. Native roles are noisy and OS-specific ("AXButton", "button",
 * "ControlType.Button"); the harness normalizes them to a small stable
 * vocabulary and derives whether an element is actionable.
 */

const ACTIONABLE_ROLES = new Set([
  'button',
  'link',
  'menuitem',
  'menubaritem',
  'checkbox',
  'radiobutton',
  'tab',
  'textfield',
  'combobox',
  'listitem',
  'switch',
  'slider',
]);

/** Map a raw macOS AX role or Windows UIA control type onto a normalized role. */
export function normalizeRole(rawRole: string | undefined | null): string {
  if (!rawRole) return 'unknown';
  const cleaned = rawRole
    .replace(/^AX/, '')
    .replace(/^ControlType\./, '')
    .trim()
    .toLowerCase();

  const aliases: Record<string, string> = {
    statictext: 'text',
    text: 'text',
    edit: 'textfield',
    textarea: 'textfield',
    textfield: 'textfield',
    push: 'button',
    pushbutton: 'button',
    button: 'button',
    menubutton: 'button',
    hyperlink: 'link',
    link: 'link',
    menuitem: 'menuitem',
    menubaritem: 'menubaritem',
    checkbox: 'checkbox',
    check: 'checkbox',
    radiobutton: 'radiobutton',
    radio: 'radiobutton',
    tabitem: 'tab',
    tab: 'tab',
    list: 'list',
    listitem: 'listitem',
    combobox: 'combobox',
    group: 'group',
    window: 'window',
    image: 'image',
    slider: 'slider',
    toggle: 'switch',
    switch: 'switch',
  };

  return aliases[cleaned] ?? cleaned;
}

export function isActionableRole(normalizedRole: string): boolean {
  return ACTIONABLE_ROLES.has(normalizedRole);
}
