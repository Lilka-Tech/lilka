import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { applyAutofillToElement, classifyAutofillField, isNewPasswordInput } from '@/client/lilka/electron/work-browser-autofill-dom';

let win: Window;

beforeEach(() => {
  win = new Window({ url: 'https://app.example.com/login' });
  globalThis.window = win as unknown as Window & typeof globalThis;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLInputElement = win.HTMLInputElement as unknown as typeof HTMLInputElement;
  globalThis.Element = win.Element as unknown as typeof Element;
  globalThis.Node = win.Node as unknown as typeof Node;
  globalThis.Event = win.Event as unknown as typeof Event;
});

afterEach(async () => {
  await win.happyDOM.close();
});

describe('work-browser-autofill-dom', () => {
  it('classifies login username/password fields and excludes unrelated text inputs', () => {
    document.body.innerHTML = `
      <input id="search" type="search" />
      <form id="login">
        <input id="user" type="email" name="email" autocomplete="username" />
        <input id="pass" type="password" name="password" autocomplete="current-password" />
      </form>
    `;
    expect(classifyAutofillField(document.getElementById('search'))).toBeNull();
    expect(classifyAutofillField(document.getElementById('user'))).toBe('username');
    expect(classifyAutofillField(document.getElementById('pass'))).toBe('password');
  });

  it('detects signup / new-password forms including confirm password inputs', () => {
    document.body.innerHTML = `
      <form id="signup" action="/register">
        <input id="email" type="email" />
        <input id="pw1" type="password" autocomplete="new-password" />
        <input id="pw2" type="password" name="confirm_password" />
      </form>
    `;
    const pw1 = document.getElementById('pw1') as HTMLInputElement;
    expect(isNewPasswordInput(pw1)).toBe(true);
    expect(classifyAutofillField(pw1)).toBe('new-password');
  });

  it('fills username, password, and confirm-password using native setter and dispatches input/change events', () => {
    document.body.innerHTML = `
      <form id="signup">
        <input id="email" type="email" />
        <input id="pw1" type="password" />
        <input id="pw2" type="password" />
      </form>
    `;
    const email = document.getElementById('email') as HTMLInputElement;
    const pw1 = document.getElementById('pw1') as HTMLInputElement;
    const pw2 = document.getElementById('pw2') as HTMLInputElement;

    const events: string[] = [];
    for (const el of [email, pw1, pw2]) {
      el.addEventListener('input', () => events.push(`${el.id}:input`));
      el.addEventListener('change', () => events.push(`${el.id}:change`));
    }

    const result = applyAutofillToElement(pw1, {
      fieldToken: 'tok-1',
      username: 'new@example.com',
      password: 'Generated!Password123',
      fillConfirm: true,
    });
    expect(result).toEqual({ filledUsername: true, filledPassword: true });
    expect(email.value).toBe('new@example.com');
    expect(pw1.value).toBe('Generated!Password123');
    expect(pw2.value).toBe('Generated!Password123');
    expect(events).toEqual(['email:input', 'email:change', 'pw1:input', 'pw1:change', 'pw2:input', 'pw2:change']);
  });
});
