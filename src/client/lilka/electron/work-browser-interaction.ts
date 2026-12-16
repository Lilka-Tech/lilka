import type { WebContents } from 'electron';
import { ensureCdpAttached, ensureCdpDomain, sendCdpCommand } from './work-browser-cdp';
import type { WorkBrowserTarget } from './work-browser-driver.types';
import { resolveWorkBrowserTarget } from './work-browser-locator';
import { actOnWorkBrowserRef } from './work-browser-ref-action';
import { isValidSnapshotRef } from './work-browser-snapshot';
import { resolveSnapshotRefForTab } from './work-browser-tab-state';

export type MouseButtonName = 'left' | 'right' | 'middle';
export type ModifierKeyName = 'shift' | 'control' | 'alt' | 'meta';

type KeyDefinition = {
  key: string;
  code: string;
  keyCode: number;
  text?: string;
};

const NAMED_KEYS: Record<string, KeyDefinition> = {
  enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  return: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  esc: { key: 'Escape', code: 'Escape', keyCode: 27 },
  backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
  delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
  space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
  ' ': { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
  arrowup: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  arrowdown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  arrowright: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  home: { key: 'Home', code: 'Home', keyCode: 36 },
  end: { key: 'End', code: 'End', keyCode: 35 },
  pageup: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
  pagedown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
  insert: { key: 'Insert', code: 'Insert', keyCode: 45 },
};

export function modifierBitmask(modifiers: ModifierKeyName[] = []): number {
  let mask = 0;
  for (const mod of modifiers) {
    if (mod === 'alt') mask |= 1;
    else if (mod === 'control') mask |= 2;
    else if (mod === 'meta') mask |= 4;
    else if (mod === 'shift') mask |= 8;
  }
  return mask;
}

export function parseKeyChord(rawKey: string, explicitModifiers: ModifierKeyName[] = []): { def: KeyDefinition; modifiers: ModifierKeyName[] } {
  const modifiers = new Set<ModifierKeyName>(explicitModifiers);
  const segments = rawKey.includes('+') && rawKey.length > 1 ? rawKey.split('+').map((s) => s.trim()) : [rawKey];
  const base = segments.pop() ?? rawKey;

  for (const seg of segments) {
    const low = seg.toLowerCase();
    if (low === 'ctrl' || low === 'control') modifiers.add('control');
    else if (low === 'cmd' || low === 'meta' || low === 'command' || low === 'super') modifiers.add('meta');
    else if (low === 'alt' || low === 'option') modifiers.add('alt');
    else if (low === 'shift') modifiers.add('shift');
  }

  const lower = base.toLowerCase();
  const named = NAMED_KEYS[lower];
  if (named) return { def: named, modifiers: [...modifiers] };

  const fKey = /^f([1-9]|1[0-2])$/i.exec(base);
  if (fKey) {
    const num = Number(fKey[1]);
    return { def: { key: `F${num}`, code: `F${num}`, keyCode: 111 + num }, modifiers: [...modifiers] };
  }

  if (base.length === 1) {
    const upper = base.toUpperCase();
    const isLetter = upper >= 'A' && upper <= 'Z';
    const isDigit = base >= '0' && base <= '9';
    return {
      def: {
        key: base,
        code: isLetter ? `Key${upper}` : isDigit ? `Digit${base}` : base,
        keyCode: upper.charCodeAt(0),
        text: modifiers.size === 0 || (modifiers.size === 1 && modifiers.has('shift')) ? base : undefined,
      },
      modifiers: [...modifiers],
    };
  }

  return { def: { key: base, code: base, keyCode: 0 }, modifiers: [...modifiers] };
}

function buttonBit(button: MouseButtonName): number {
  if (button === 'right') return 2;
  if (button === 'middle') return 4;
  return 1;
}

export async function dispatchCdpKeyPress(
  wc: WebContents,
  rawKey: string,
  modifiers: ModifierKeyName[] = [],
): Promise<{ pressed: string; modifiers: ModifierKeyName[] }> {
  const { def, modifiers: resolvedMods } = parseKeyChord(rawKey, modifiers);
  const cdpReady = await ensureCdpAttached(wc);
  if (cdpReady) {
    const mask = modifierBitmask(resolvedMods);
    await sendCdpCommand(wc, 'Input.dispatchKeyEvent', {
      type: def.text ? 'keyDown' : 'rawKeyDown',
      key: def.key,
      code: def.code,
      windowsVirtualKeyCode: def.keyCode,
      nativeVirtualKeyCode: def.keyCode,
      modifiers: mask,
      ...(def.text ? { text: def.text, unmodifiedText: def.text } : {}),
    });
    await sendCdpCommand(wc, 'Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: def.key,
      code: def.code,
      windowsVirtualKeyCode: def.keyCode,
      nativeVirtualKeyCode: def.keyCode,
      modifiers: mask,
    });
    return { pressed: def.key, modifiers: resolvedMods };
  }

  // Fallback to Electron sendInputEvent
  wc.sendInputEvent({ type: 'keyDown', keyCode: def.key, modifiers: resolvedMods });
  if (def.key.length === 1 && resolvedMods.length === 0) {
    wc.sendInputEvent({ type: 'char', keyCode: def.key });
  }
  wc.sendInputEvent({ type: 'keyUp', keyCode: def.key, modifiers: resolvedMods });
  return { pressed: def.key, modifiers: resolvedMods };
}

export async function performClick(
  wc: WebContents,
  projectId: string,
  tabId: string | undefined,
  options: {
    target: WorkBrowserTarget;
    button?: MouseButtonName;
    clickCount?: number;
    modifiers?: ModifierKeyName[];
    position?: { x: number; y: number };
    force?: boolean;
    timeoutMs?: number;
  },
): Promise<Record<string, unknown>> {
  const button: MouseButtonName = options.button ?? 'left';
  const clickCount = Math.max(1, Math.min(3, Math.trunc(options.clickCount ?? 1) || 1));
  const modifiers = options.modifiers ?? [];

  if (typeof options.target.x === 'number' && typeof options.target.y === 'number') {
    await dispatchMouseClickAt(wc, options.target.x, options.target.y, button, clickCount, modifiers);
    return { clicked: `(${options.target.x},${options.target.y})`, x: options.target.x, y: options.target.y, button, clickCount };
  }

  const located = await resolveWorkBrowserTarget(wc, options.target, {
    projectId,
    tabId,
    timeoutMs: options.timeoutMs,
    requireVisible: !options.force,
    requireEnabled: !options.force,
    scrollIntoView: true,
  });

  const x = options.position ? located.x + options.position.x : located.centerX;
  const y = options.position ? located.y + options.position.y : located.centerY;

  const cdpReady = await ensureCdpAttached(wc);
  if (cdpReady) {
    await dispatchMouseClickAt(wc, x, y, button, clickCount, modifiers);
  } else if (options.target.ref) {
    const { resolvedRef } = resolveSnapshotRefForTab(projectId, tabId, options.target.ref);
    await actOnWorkBrowserRef(wc, resolvedRef);
  } else {
    await wc.executeJavaScript(
      `(() => {
        const el = window.__lilkaLocatedElements?.get(${JSON.stringify(located.token)});
        if (el && typeof el.click === 'function') el.click();
      })()`,
      true,
    );
  }

  return {
    clicked: options.target.ref ?? options.target.selector ?? located.role,
    role: located.role,
    text: located.text,
    x: Math.round(x),
    y: Math.round(y),
    button,
    clickCount,
    trusted: cdpReady,
  };
}

export async function dispatchMouseClickAt(
  wc: WebContents,
  x: number,
  y: number,
  button: MouseButtonName = 'left',
  clickCount = 1,
  modifiers: ModifierKeyName[] = [],
): Promise<void> {
  const mask = modifierBitmask(modifiers);
  const buttons = buttonBit(button);
  await sendCdpCommand(wc, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, modifiers: mask });
  for (let count = 1; count <= clickCount; count++) {
    await sendCdpCommand(wc, 'Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button,
      buttons,
      clickCount: count,
      modifiers: mask,
    });
    await sendCdpCommand(wc, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button,
      buttons: 0,
      clickCount: count,
      modifiers: mask,
    });
  }
}

export async function performHover(
  wc: WebContents,
  projectId: string,
  tabId: string | undefined,
  options: { target: WorkBrowserTarget; timeoutMs?: number },
): Promise<Record<string, unknown>> {
  let x: number;
  let y: number;
  let label = 'coordinates';

  if (typeof options.target.x === 'number' && typeof options.target.y === 'number') {
    x = options.target.x;
    y = options.target.y;
  } else {
    const located = await resolveWorkBrowserTarget(wc, options.target, {
      projectId,
      tabId,
      timeoutMs: options.timeoutMs,
      requireVisible: true,
      scrollIntoView: true,
    });
    x = located.centerX;
    y = located.centerY;
    label = options.target.ref ?? options.target.selector ?? located.role;
  }

  const cdpReady = await ensureCdpAttached(wc);
  if (cdpReady) {
    await sendCdpCommand(wc, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  } else {
    wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
  }
  return { hovered: label, x: Math.round(x), y: Math.round(y), trusted: cdpReady };
}

export async function performFillOrType(
  wc: WebContents,
  projectId: string,
  tabId: string | undefined,
  options: {
    target: WorkBrowserTarget;
    text: string;
    clearFirst?: boolean;
    sequential?: boolean;
    delayMs?: number;
    submit?: boolean;
    timeoutMs?: number;
  },
): Promise<Record<string, unknown>> {
  const located = await resolveWorkBrowserTarget(wc, options.target, {
    projectId,
    tabId,
    timeoutMs: options.timeoutMs,
    requireVisible: true,
    requireEnabled: true,
    requireEditable: true,
    scrollIntoView: true,
  });

  const cdpReady = await ensureCdpAttached(wc);
  if (cdpReady) {
    await dispatchMouseClickAt(wc, located.centerX, located.centerY, 'left', 1, []);
    await wc.executeJavaScript(
      `(() => {
        const el = window.__lilkaLocatedElements?.get(${JSON.stringify(located.token)});
        if (el && typeof el.focus === 'function') el.focus();
      })()`,
      true,
    );

    if (options.clearFirst !== false) {
      const selectAllMod: ModifierKeyName = process.platform === 'darwin' ? 'meta' : 'control';
      await dispatchCdpKeyPress(wc, 'a', [selectAllMod]);
      await dispatchCdpKeyPress(wc, 'Backspace', []);
    }

    if (options.sequential) {
      const delay = Math.max(0, Math.min(200, Math.trunc(options.delayMs ?? 15)));
      for (const ch of options.text) {
        await dispatchCdpKeyPress(wc, ch, []);
        if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      }
    } else if (options.text.length > 0) {
      await sendCdpCommand(wc, 'Input.insertText', { text: options.text });
    }

    if (options.submit) {
      await dispatchCdpKeyPress(wc, 'Enter', []);
    }
    return {
      typed: options.target.ref ?? options.target.selector ?? located.role,
      length: options.text.length,
      trusted: true,
    };
  }

  // Fallback when debugger is unavailable
  if (options.target.ref) {
    const { resolvedRef } = resolveSnapshotRefForTab(projectId, tabId, options.target.ref);
    if (isValidSnapshotRef(resolvedRef)) {
      await actOnWorkBrowserRef(wc, resolvedRef, options.text, options.submit);
      return { typed: options.target.ref, length: options.text.length, trusted: false };
    }
  }
  await wc.executeJavaScript(
    `(() => {
      const el = window.__lilkaLocatedElements?.get(${JSON.stringify(located.token)});
      if (!el) return;
      el.focus();
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, ${JSON.stringify(options.text)});
      } else if (el.isContentEditable) {
        el.textContent = ${JSON.stringify(options.text)};
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (${options.submit ? 'true' : 'false'} && el.form) el.form.requestSubmit();
    })()`,
    true,
  );
  return { typed: options.target.ref ?? options.target.selector ?? located.role, length: options.text.length, trusted: false };
}

export async function performCheck(
  wc: WebContents,
  projectId: string,
  tabId: string | undefined,
  options: { target: WorkBrowserTarget; checked: boolean; timeoutMs?: number },
): Promise<Record<string, unknown>> {
  const located = await resolveWorkBrowserTarget(wc, options.target, {
    projectId,
    tabId,
    timeoutMs: options.timeoutMs,
    requireVisible: true,
    requireEnabled: true,
    scrollIntoView: true,
  });

  if (located.checked === options.checked) {
    return { changed: false, checked: options.checked };
  }

  await performClick(wc, projectId, tabId, { target: options.target, timeoutMs: options.timeoutMs });
  return { changed: true, checked: options.checked };
}

export async function performDrag(
  wc: WebContents,
  projectId: string,
  tabId: string | undefined,
  options: { source: WorkBrowserTarget; target: WorkBrowserTarget; steps?: number; timeoutMs?: number },
): Promise<Record<string, unknown>> {
  const srcPoint =
    typeof options.source.x === 'number' && typeof options.source.y === 'number'
      ? { x: options.source.x, y: options.source.y }
      : await resolveWorkBrowserTarget(wc, options.source, {
          projectId,
          tabId,
          timeoutMs: options.timeoutMs,
          requireVisible: true,
          scrollIntoView: true,
        }).then((r) => ({ x: r.centerX, y: r.centerY }));

  const dstPoint =
    typeof options.target.x === 'number' && typeof options.target.y === 'number'
      ? { x: options.target.x, y: options.target.y }
      : await resolveWorkBrowserTarget(wc, options.target, {
          projectId,
          tabId,
          timeoutMs: options.timeoutMs,
          requireVisible: true,
          scrollIntoView: true,
        }).then((r) => ({ x: r.centerX, y: r.centerY }));

  const steps = Math.max(2, Math.min(40, Math.trunc(options.steps ?? 10)));
  await ensureCdpAttached(wc);
  await sendCdpCommand(wc, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: srcPoint.x, y: srcPoint.y });
  await sendCdpCommand(wc, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: srcPoint.x, y: srcPoint.y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= steps; i++) {
    const progress = i / steps;
    const x = srcPoint.x + (dstPoint.x - srcPoint.x) * progress;
    const y = srcPoint.y + (dstPoint.y - srcPoint.y) * progress;
    await sendCdpCommand(wc, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
    await new Promise((resolve) => setTimeout(resolve, 12));
  }
  await sendCdpCommand(wc, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: dstPoint.x, y: dstPoint.y, button: 'left', buttons: 0, clickCount: 1 });

  return {
    dragged: true,
    from: { x: Math.round(srcPoint.x), y: Math.round(srcPoint.y) },
    to: { x: Math.round(dstPoint.x), y: Math.round(dstPoint.y) },
  };
}

export async function performMouseAction(
  wc: WebContents,
  options: {
    action: 'move' | 'down' | 'up' | 'click' | 'dblclick' | 'wheel';
    x: number;
    y: number;
    button?: MouseButtonName;
    deltaX?: number;
    deltaY?: number;
    modifiers?: ModifierKeyName[];
  },
): Promise<Record<string, unknown>> {
  const button: MouseButtonName = options.button ?? 'left';
  const modifiers = options.modifiers ?? [];
  const mask = modifierBitmask(modifiers);
  await ensureCdpAttached(wc);

  if (options.action === 'move') {
    await sendCdpCommand(wc, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: options.x, y: options.y, modifiers: mask });
  } else if (options.action === 'down') {
    await sendCdpCommand(wc, 'Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: options.x,
      y: options.y,
      button,
      buttons: buttonBit(button),
      clickCount: 1,
      modifiers: mask,
    });
  } else if (options.action === 'up') {
    await sendCdpCommand(wc, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: options.x,
      y: options.y,
      button,
      buttons: 0,
      clickCount: 1,
      modifiers: mask,
    });
  } else if (options.action === 'click') {
    await dispatchMouseClickAt(wc, options.x, options.y, button, 1, modifiers);
  } else if (options.action === 'dblclick') {
    await dispatchMouseClickAt(wc, options.x, options.y, button, 2, modifiers);
  } else if (options.action === 'wheel') {
    await sendCdpCommand(wc, 'Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: options.x,
      y: options.y,
      deltaX: options.deltaX ?? 0,
      deltaY: options.deltaY ?? 0,
      modifiers: mask,
    });
  }

  return { action: options.action, x: options.x, y: options.y, button };
}

export async function performUploadFiles(
  wc: WebContents,
  projectId: string,
  tabId: string | undefined,
  options: { target: WorkBrowserTarget; files: string[]; timeoutMs?: number },
): Promise<Record<string, unknown>> {
  if (!Array.isArray(options.files) || options.files.length === 0) {
    throw Object.assign(new Error('upload_files requires at least one validated file path'), { code: 'execution_failed' });
  }
  const located = await resolveWorkBrowserTarget(wc, options.target, {
    projectId,
    tabId,
    timeoutMs: options.timeoutMs,
    requireVisible: false,
    requireEnabled: true,
    scrollIntoView: false,
  });

  if (located.tag !== 'input') {
    throw Object.assign(new Error('target_not_editable: upload_files target must be an <input type="file"> element'), { code: 'target_not_editable' });
  }

  const domReady = await ensureCdpDomain(wc, 'DOM');
  const runtimeReady = await ensureCdpDomain(wc, 'Runtime');
  if (!domReady || !runtimeReady) {
    throw Object.assign(new Error('CDP DOM domain is unavailable for file upload'), { code: 'cdp_unavailable' });
  }

  const evaluated = await sendCdpCommand<{ result?: { objectId?: string } }>(wc, 'Runtime.evaluate', {
    expression: `window.__lilkaLocatedElements?.get(${JSON.stringify(located.token)})`,
    returnByValue: false,
  });
  const objectId = evaluated?.result?.objectId;
  if (!objectId) {
    throw Object.assign(new Error('Could not resolve file input node via CDP'), { code: 'element_not_found' });
  }

  try {
    const described = await sendCdpCommand<{ node?: { backendNodeId?: number } }>(wc, 'DOM.describeNode', { objectId });
    const backendNodeId = described?.node?.backendNodeId;
    if (typeof backendNodeId !== 'number') {
      throw Object.assign(new Error('Could not obtain backendNodeId for file input'), { code: 'element_not_found' });
    }
    await sendCdpCommand(wc, 'DOM.setFileInputFiles', {
      backendNodeId,
      files: options.files,
    });
    return { uploaded: true, fileCount: options.files.length };
  } finally {
    await sendCdpCommand(wc, 'Runtime.releaseObject', { objectId }).catch(() => undefined);
  }
}

export async function performSelectOption(
  wc: WebContents,
  projectId: string,
  tabId: string | undefined,
  options: { target: WorkBrowserTarget; value?: string; label?: string; index?: number; values?: string[]; timeoutMs?: number },
): Promise<Record<string, unknown>> {
  const located = await resolveWorkBrowserTarget(wc, options.target, {
    projectId,
    tabId,
    timeoutMs: options.timeoutMs,
    requireVisible: false,
    requireEnabled: true,
    scrollIntoView: true,
  });

  const outcome = (await wc.executeJavaScript(
    `(() => {
      const el = window.__lilkaLocatedElements?.get(${JSON.stringify(located.token)});
      if (!el || !el.isConnected) return { error: 'stale_ref' };
      if (!(el instanceof HTMLSelectElement)) return { error: 'target_not_editable' };
      if (el.disabled) return { error: 'target_disabled' };

      const multiValues = ${JSON.stringify(options.values ?? null)};
      if (Array.isArray(multiValues) && multiValues.length > 0) {
        const want = new Set(multiValues.map(String));
        const selected = [];
        for (const opt of Array.from(el.options)) {
          opt.selected = want.has(opt.value) || want.has(opt.text.trim());
          if (opt.selected) selected.push({ value: opt.value, label: opt.text.trim() });
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { selectedValues: selected.map((s) => s.value), selectedLabels: selected.map((s) => s.label), selectedValue: selected[0]?.value ?? '', selectedLabel: selected[0]?.label ?? '' };
      }

      const targetValue = ${JSON.stringify(options.value ?? null)};
      const targetLabel = ${JSON.stringify(options.label ?? null)};
      const targetIndex = ${options.index === undefined ? 'null' : Math.trunc(options.index)};
      let option = null;
      if (targetIndex !== null && targetIndex >= 0 && targetIndex < el.options.length) {
        option = el.options[targetIndex];
      } else {
        option = Array.from(el.options).find((opt) =>
          (targetValue !== null && opt.value === targetValue) ||
          (targetLabel !== null && opt.text.trim().toLowerCase() === String(targetLabel).trim().toLowerCase())
        );
      }
      if (!option) return { error: 'option_not_found' };
      el.value = option.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { selectedValue: option.value, selectedLabel: option.text.trim() };
    })()`,
    true,
  )) as Record<string, unknown>;

  if (outcome.error === 'stale_ref') throw Object.assign(new Error('stale_ref: Take a new snapshot before selecting'), { code: 'stale_ref' });
  if (outcome.error === 'target_not_editable')
    throw Object.assign(new Error('target_not_editable: Target element is not a <select>'), { code: 'target_not_editable' });
  if (outcome.error === 'target_disabled') throw Object.assign(new Error('target_disabled: Select element is disabled'), { code: 'target_disabled' });
  if (outcome.error === 'option_not_found') throw Object.assign(new Error('Requested option was not found in <select>'), { code: 'execution_failed' });
  return outcome;
}
