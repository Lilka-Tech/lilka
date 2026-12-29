export type AutofillFieldKind = 'username' | 'password' | 'new-password';

export interface AutofillRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface AutofillFocusPayload {
  fieldToken: string;
  fieldKind: AutofillFieldKind;
  rect: AutofillRect;
  url: string;
  origin: string;
  title: string;
  hasUsernameField: boolean;
  hasPasswordField: boolean;
  hasConfirmPasswordField: boolean;
  currentUsername: string;
}

export interface AutofillApplyPayload {
  fieldToken: string;
  username?: string;
  password?: string;
  fillConfirm?: boolean;
}

const USERNAME_HINT_PATTERN = /\b(user(name)?|email|e-mail|login|account|identifier)\b/i;
const NEW_PASSWORD_HINT_PATTERN = /(sign[_-]?up|register|create[_-]?(account|pass)|new[_-]?pass|change[_-]?pass|reset[_-]?pass|confirm)/i;
const IGNORED_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'image', 'reset', 'range', 'color', 'date', 'search']);

function isVisibleAndEditable(el: HTMLInputElement): boolean {
  if (el.disabled || el.readOnly) return false;
  if (IGNORED_INPUT_TYPES.has((el.type || 'text').toLowerCase())) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  return true;
}

function isPasswordInput(el: Element | null): boolean {
  if (!(el instanceof HTMLInputElement)) return false;
  return el.type.toLowerCase() === 'password' && isVisibleAndEditable(el);
}

function getFieldContainer(input: HTMLInputElement): Element {
  if (input.form) return input.form;
  let current: Element | null = input.parentElement;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (current.querySelectorAll('input').length >= 2) return current;
    current = current.parentElement;
  }
  return input.parentElement ?? input.ownerDocument.body;
}

function getPasswordInputs(container: Element): HTMLInputElement[] {
  return [...container.querySelectorAll('input')].filter(isPasswordInput);
}

export function isNewPasswordInput(el: HTMLInputElement): boolean {
  const ac = (el.getAttribute('autocomplete') ?? '').toLowerCase();
  if (ac.includes('new-password')) return true;
  if (ac.includes('current-password')) return false;

  const container = getFieldContainer(el);
  if (getPasswordInputs(container).length >= 2) return true;

  const hints = [el.name, el.id, el.placeholder, container.getAttribute('action') ?? '', container.id, container.className].join(' ');
  return NEW_PASSWORD_HINT_PATTERN.test(hints);
}

function findCompanionUsernameInput(anchor: HTMLInputElement): HTMLInputElement | null {
  const container = getFieldContainer(anchor);
  const candidates = [...container.querySelectorAll('input')].filter((input): input is HTMLInputElement => {
    if (!isVisibleAndEditable(input)) return false;
    const type = (input.type || 'text').toLowerCase();
    return type === 'email' || type === 'text' || type === 'tel';
  });

  const explicit = candidates.find((input) => {
    const ac = (input.getAttribute('autocomplete') ?? '').toLowerCase();
    return ac.includes('username') || ac.includes('email') || input.type.toLowerCase() === 'email';
  });
  if (explicit) return explicit;

  const hinted = candidates.find((input) => {
    const hints = [input.name, input.id, input.placeholder, input.getAttribute('aria-label') ?? ''].join(' ');
    return USERNAME_HINT_PATTERN.test(hints);
  });
  if (hinted) return hinted;

  // Fall back to the text input immediately preceding a password field in the same form.
  if (isPasswordInput(anchor)) {
    const before = candidates.filter((input) => Boolean(input.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING));
    return before.at(-1) ?? null;
  }

  return null;
}

function hasUsernameAutocomplete(el: HTMLInputElement): boolean {
  const ac = (el.getAttribute('autocomplete') ?? '').toLowerCase();
  return ac.includes('username') || ac.includes('email');
}

function matchesUsernameHints(el: HTMLInputElement, firstPassword: HTMLInputElement): boolean {
  const hints = [el.name, el.id, el.placeholder, el.getAttribute('aria-label') ?? ''].join(' ');
  return USERNAME_HINT_PATTERN.test(hints) || findCompanionUsernameInput(firstPassword) === el;
}

function isEligibleUsernameInput(el: HTMLInputElement, container: Element): boolean {
  const type = (el.type || 'text').toLowerCase();
  if (type !== 'email' && type !== 'text' && type !== 'tel') return false;
  if (hasUsernameAutocomplete(el)) return true;
  const passwords = getPasswordInputs(container);
  if (passwords.length === 0) return false;
  return type === 'email' || matchesUsernameHints(el, passwords[0]);
}

function fillPasswordFields(anchor: HTMLInputElement, passwords: HTMLInputElement[], password: string, fillConfirm?: boolean): boolean {
  const primaryPassword = isPasswordInput(anchor) ? anchor : passwords[0];
  if (!primaryPassword) return false;
  setNativeInputValue(primaryPassword, password);
  if (fillConfirm && passwords.length >= 2) {
    for (const pwd of passwords) {
      if (pwd !== primaryPassword) setNativeInputValue(pwd, password);
    }
  }
  return true;
}

export function classifyAutofillField(el: Element | null): AutofillFieldKind | null {
  if (!(el instanceof HTMLInputElement) || !isVisibleAndEditable(el)) return null;
  if (isPasswordInput(el)) return isNewPasswordInput(el) ? 'new-password' : 'password';
  return isEligibleUsernameInput(el, getFieldContainer(el)) ? 'username' : null;
}

export function buildAutofillFocusPayload(el: HTMLInputElement, fieldToken: string): AutofillFocusPayload | null {
  const fieldKind = classifyAutofillField(el);
  if (!fieldKind) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;

  const container = getFieldContainer(el);
  const passwords = getPasswordInputs(container);
  const usernameInput = fieldKind === 'username' ? el : findCompanionUsernameInput(el);
  const doc = el.ownerDocument;
  const win = doc.defaultView;

  return {
    fieldToken,
    fieldKind,
    rect: {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    },
    url: win?.location.href ?? '',
    origin: win?.location.origin ?? '',
    title: doc.title ?? '',
    hasUsernameField: Boolean(usernameInput),
    hasPasswordField: passwords.length > 0,
    hasConfirmPasswordField: passwords.length >= 2,
    currentUsername: usernameInput?.value?.trim() ?? '',
  };
}

/** Uses the native HTMLInputElement setter so React/Vue/Angular controlled inputs update properly. */
function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const win = input.ownerDocument.defaultView;
  const proto = win?.HTMLInputElement.prototype ?? HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) {
    setter.call(input, value);
  } else {
    input.value = value;
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

export function applyAutofillToElement(anchor: HTMLInputElement, payload: AutofillApplyPayload): { filledUsername: boolean; filledPassword: boolean } {
  const container = getFieldContainer(anchor);
  const passwords = getPasswordInputs(container);
  const usernameInput = isPasswordInput(anchor) ? findCompanionUsernameInput(anchor) : anchor;
  let filledUsername = false;
  if (payload.username && usernameInput) {
    setNativeInputValue(usernameInput, payload.username);
    filledUsername = true;
  }
  const filledPassword = payload.password ? fillPasswordFields(anchor, passwords, payload.password, payload.fillConfirm) : false;
  return { filledUsername, filledPassword };
}
