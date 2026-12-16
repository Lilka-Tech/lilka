import { randomBytes } from 'node:crypto';
import type { WebContents } from 'electron';
import type { WorkBrowserTarget } from './work-browser-driver.types';
import { resolveSnapshotRefForTab } from './work-browser-tab-state';

export type ResolvedElementInfo = {
  matchedCount: number;
  tag: string;
  role: string;
  text: string;
  value?: string;
  visible: boolean;
  enabled: boolean;
  editable: boolean;
  checked?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  frameOffsetX: number;
  frameOffsetY: number;
  token: string;
};

export type LocatorResolveOptions = {
  projectId: string;
  tabId?: string;
  timeoutMs?: number;
  requireVisible?: boolean;
  requireEnabled?: boolean;
  requireEditable?: boolean;
  scrollIntoView?: boolean;
};

export type ParsedSelectorChain = {
  frames: string[];
  leaf: string;
  nth?: number;
};

export function parsePlaywrightSelectorChain(rawSelector: string): ParsedSelectorChain {
  const parts = rawSelector
    .split(/\s*>>\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return { frames: [], leaf: '' };

  let nth: number | undefined;
  const filtered: string[] = [];
  for (const part of parts) {
    const nthMatch = /^nth=(-?\d+)$/i.exec(part);
    if (nthMatch) {
      nth = Number(nthMatch[1]);
      continue;
    }
    filtered.push(part);
  }
  if (filtered.length <= 1) {
    return { frames: [], leaf: filtered[0] ?? '', ...(nth !== undefined ? { nth } : {}) };
  }
  const frames: string[] = [];
  for (let i = 0; i < filtered.length - 1; i++) {
    const seg = filtered[i];
    if (/^(?:iframe|frame)\b/i.test(seg) || seg.startsWith('frame=')) {
      frames.push(seg.startsWith('frame=') ? seg.slice('frame='.length).trim() : seg);
    } else {
      // Combine non-frame chained segments into the leaf matcher
      const remaining = filtered.slice(i).join(' >> ');
      return { frames, leaf: remaining, ...(nth !== undefined ? { nth } : {}) };
    }
  }
  return {
    frames,
    leaf: filtered[filtered.length - 1] ?? '',
    ...(nth !== undefined ? { nth } : {}),
  };
}

/**
 * In-page locator resolver script shared across interaction & query helpers.
 * Supports snapshot refs, CSS, Playwright semantic locators (role=, text=,
 * label=, placeholder=, testid=, alt=, title=), open Shadow DOM piercing, and
 * same-origin iframe chains.
 */
export function buildLocateElementScript(
  target: WorkBrowserTarget,
  resolvedRef: string | undefined,
  options: { scrollIntoView: boolean; token: string },
): string {
  const normalizedTarget: WorkBrowserTarget = {
    ...target,
    ...(resolvedRef ? { ref: resolvedRef } : {}),
  };
  const chain = normalizedTarget.selector ? parsePlaywrightSelectorChain(normalizedTarget.selector) : { frames: [], leaf: '' };
  const explicitFrames = Array.isArray(normalizedTarget.frame) ? normalizedTarget.frame : normalizedTarget.frame ? [normalizedTarget.frame] : [];
  const frameChain = [...explicitFrames, ...chain.frames];
  const effectiveNth = normalizedTarget.nth ?? chain.nth;

  return `(() => {
    const target = ${JSON.stringify(normalizedTarget)};
    const frameChain = ${JSON.stringify(frameChain)};
    const leafSelector = ${JSON.stringify(chain.leaf)};
    const effectiveNth = ${effectiveNth === undefined ? 'undefined' : effectiveNth};
    const scrollIntoView = ${options.scrollIntoView ? 'true' : 'false'};
    const token = ${JSON.stringify(options.token)};

    function roleOf(el) {
      const explicit = el.getAttribute && el.getAttribute('role');
      if (explicit) return explicit.toLowerCase();
      const tag = (el.tagName || '').toLowerCase();
      if (tag === 'button') return 'button';
      if (tag === 'a' && el.hasAttribute('href')) return 'link';
      if (tag === 'input') {
        const t = (el.type || 'text').toLowerCase();
        if (t === 'checkbox') return 'checkbox';
        if (t === 'radio') return 'radio';
        if (t === 'submit' || t === 'button' || t === 'reset') return 'button';
        if (t === 'search') return 'searchbox';
        return 'textbox';
      }
      if (tag === 'textarea') return 'textbox';
      if (tag === 'select') return 'combobox';
      if (/^h[1-6]$/.test(tag)) return 'heading';
      if (tag === 'img') return 'img';
      if (tag === 'option') return 'option';
      if (tag === 'li') return 'listitem';
      if (tag === 'nav') return 'navigation';
      if (tag === 'main') return 'main';
      if (tag === 'dialog') return 'dialog';
      return tag;
    }

    function accessibleName(el, doc) {
      const aria = el.getAttribute?.('aria-label');
      if (aria && aria.trim()) return aria.trim();
      const labelledBy = el.getAttribute?.('aria-labelledby');
      if (labelledBy) {
        const text = labelledBy.split(/\\s+/).map((id) => doc.getElementById(id)?.textContent?.trim() || '').filter(Boolean).join(' ');
        if (text) return text;
      }
      if (el.id) {
        const lbl = doc.querySelector('label[for="' + CSS.escape(el.id) + '"]');
        if (lbl?.textContent?.trim()) return lbl.textContent.trim();
      }
      const parentLabel = el.closest?.('label');
      if (parentLabel && parentLabel !== el) {
        const clone = parentLabel.cloneNode(true);
        for (const inner of clone.querySelectorAll('input,select,textarea')) inner.remove();
        const txt = (clone.textContent || '').replace(/\\s+/g, ' ').trim();
        if (txt) return txt;
      }
      const alt = el.getAttribute?.('alt') || el.getAttribute?.('title') || el.getAttribute?.('placeholder');
      if (alt && alt.trim()) return alt.trim();
      if (el instanceof HTMLInputElement && ['submit', 'button', 'reset'].includes(el.type) && el.value) return el.value.trim();
      return (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
    }

    function collectDeep(root) {
      const out = [];
      const stack = [root];
      while (stack.length > 0 && out.length < 15000) {
        const node = stack.pop();
        if (!node) continue;
        const children = node.children ? Array.from(node.children) : [];
        for (let i = children.length - 1; i >= 0; i--) {
          const child = children[i];
          if (child.id === 'lk-ref-overlay-root') continue;
          out.push(child);
          stack.push(child);
          if (child.shadowRoot) stack.push(child.shadowRoot);
        }
      }
      return out;
    }

    function queryDeepCss(root, css) {
      const out = [];
      const visit = (container) => {
        try {
          out.push(...Array.from(container.querySelectorAll(css)));
        } catch {}
        for (const el of Array.from(container.querySelectorAll('*'))) {
          if (el.shadowRoot) visit(el.shadowRoot);
        }
      };
      visit(root);
      return out;
    }

    function textMatches(actual, expected, exact) {
      const a = actual.replace(/\\s+/g, ' ').trim();
      const e = expected.replace(/\\s+/g, ' ').trim();
      if (exact) return a === e;
      return a.toLowerCase().includes(e.toLowerCase());
    }

    function matchSingleSegment(root, doc, segment) {
      const roleMatch = /^role=([a-z0-9_-]+)(?:\\[name=(?:"([^"]*)"|'([^']*)'|([^\\]]+))\\])?$/i.exec(segment);
      if (roleMatch) {
        const wantRole = roleMatch[1].toLowerCase();
        const wantName = roleMatch[2] ?? roleMatch[3] ?? roleMatch[4];
        return collectDeep(root).filter((el) => {
          if (roleOf(el) !== wantRole) return false;
          if (wantName !== undefined) return textMatches(accessibleName(el, doc), wantName, Boolean(target.exact));
          return true;
        });
      }
      const prefixMatch = /^(text|label|placeholder|testid|alt|title)=(.+)$/i.exec(segment);
      if (prefixMatch) {
        const kind = prefixMatch[1].toLowerCase();
        let val = prefixMatch[2].trim();
        let exact = Boolean(target.exact);
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
          exact = true;
        }
        return collectDeep(root).filter((el) => {
          if (kind === 'text') return textMatches(el.innerText || el.textContent || '', val, exact);
          if (kind === 'label') return textMatches(accessibleName(el, doc), val, exact);
          if (kind === 'placeholder') return textMatches(el.getAttribute?.('placeholder') || '', val, exact);
          if (kind === 'testid') return (el.getAttribute?.('data-testid') || el.getAttribute?.('data-test-id') || '') === val;
          if (kind === 'alt') return textMatches(el.getAttribute?.('alt') || '', val, exact);
          if (kind === 'title') return textMatches(el.getAttribute?.('title') || '', val, exact);
          return false;
        });
      }
      return queryDeepCss(root, segment);
    }

    let doc = document;
    let frameOffsetX = 0;
    let frameOffsetY = 0;
    for (const frameSel of frameChain) {
      const frameEl = queryDeepCss(doc, frameSel)[0];
      if (!frameEl || !(frameEl instanceof HTMLIFrameElement)) {
        return { error: 'element_not_found', message: 'Frame not found: ' + frameSel };
      }
      const frameRect = frameEl.getBoundingClientRect();
      frameOffsetX += frameRect.left;
      frameOffsetY += frameRect.top;
      try {
        if (!frameEl.contentDocument) return { error: 'element_not_found', message: 'Frame document unavailable: ' + frameSel };
        doc = frameEl.contentDocument;
      } catch {
        return { error: 'element_not_found', message: 'Cross-origin frame cannot be accessed directly via DOM: ' + frameSel };
      }
    }

    let matches = [];
    if (target.ref) {
      const refEl = window.__lilkaSnapshotRefs?.get(target.ref);
      if (window.__lilkaSnapshotUrl !== location.href || !refEl || !refEl.isConnected) {
        return { error: 'stale_ref', message: 'stale_ref: Take a new snapshot before interacting' };
      }
      matches = [refEl];
    } else if (target.role) {
      const wantRole = String(target.role).toLowerCase();
      matches = collectDeep(doc).filter((el) => {
        if (roleOf(el) !== wantRole) return false;
        if (target.name !== undefined) return textMatches(accessibleName(el, doc), String(target.name), Boolean(target.exact));
        return true;
      });
    } else if (target.text !== undefined) {
      matches = collectDeep(doc).filter((el) => {
        const own = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
        if (!textMatches(own, String(target.text), Boolean(target.exact))) return false;
        // Prefer innermost matching element over parent containers
        const childMatches = Array.from(el.children || []).some((ch) => textMatches(ch.innerText || ch.textContent || '', String(target.text), Boolean(target.exact)));
        return !childMatches;
      });
    } else if (target.label !== undefined) {
      matches = collectDeep(doc).filter((el) => {
        const tag = el.tagName.toLowerCase();
        if (!['input', 'textarea', 'select', 'button'].includes(tag) && !el.isContentEditable && !el.getAttribute('role')) return false;
        return textMatches(accessibleName(el, doc), String(target.label), Boolean(target.exact));
      });
    } else if (target.placeholder !== undefined) {
      matches = collectDeep(doc).filter((el) => textMatches(el.getAttribute?.('placeholder') || '', String(target.placeholder), Boolean(target.exact)));
    } else if (target.testId !== undefined) {
      matches = collectDeep(doc).filter((el) => (el.getAttribute?.('data-testid') || el.getAttribute?.('data-test-id') || '') === String(target.testId));
    } else if (target.altText !== undefined) {
      matches = collectDeep(doc).filter((el) => textMatches(el.getAttribute?.('alt') || '', String(target.altText), Boolean(target.exact)));
    } else if (target.title !== undefined) {
      matches = collectDeep(doc).filter((el) => textMatches(el.getAttribute?.('title') || '', String(target.title), Boolean(target.exact)));
    } else if (leafSelector) {
      const subSegments = leafSelector.split(/\\s*>>\\s*/).map((s) => s.trim()).filter(Boolean);
      let roots = [doc];
      for (const seg of subSegments) {
        const next = [];
        for (const r of roots) next.push(...matchSingleSegment(r, doc, seg));
        roots = next;
      }
      matches = roots;
    }

    if (matches.length === 0) {
      return { error: 'element_not_found', message: 'No element matched target' };
    }

    if (target.strict === true && effectiveNth === undefined && matches.length > 1) {
      return {
        error: 'strict_mode_violation',
        message: 'Strict locator matched ' + matches.length + ' elements; refine selector or pass nth/first/last',
        matchedCount: matches.length,
      };
    }

    const idx = effectiveNth === undefined ? 0 : effectiveNth < 0 ? matches.length + effectiveNth : effectiveNth;
    const el = matches[idx];
    if (!el) {
      return { error: 'element_not_found', message: 'Matched ' + matches.length + ' elements, index ' + effectiveNth + ' out of bounds' };
    }

    if (scrollIntoView && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
    }

    const rect = el.getBoundingClientRect();
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
    const visible = Boolean(
      !el.hidden &&
      (!cs || (cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity || '1') > 0)) &&
      (rect.width > 0 || rect.height > 0),
    );
    const enabled = !(el.disabled || el.matches?.(':disabled') || el.getAttribute?.('aria-disabled') === 'true');
    const isInput = el instanceof HTMLInputElement;
    const textualInput = isInput && !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'image', 'hidden'].includes((el.type || 'text').toLowerCase());
    const editable = Boolean(
      enabled &&
      !el.readOnly &&
      (textualInput || el instanceof HTMLTextAreaElement || el.isContentEditable),
    );

    window.__lilkaLocatedElements = window.__lilkaLocatedElements || new Map();
    window.__lilkaLocatedElements.set(token, el);
    if (window.__lilkaLocatedElements.size > 40) {
      const oldest = window.__lilkaLocatedElements.keys().next().value;
      if (oldest) window.__lilkaLocatedElements.delete(oldest);
    }

    const x = rect.left + frameOffsetX;
    const y = rect.top + frameOffsetY;
    return {
      matchedCount: matches.length,
      tag: (el.tagName || '').toLowerCase(),
      role: roleOf(el),
      text: (el.innerText || el.textContent || accessibleName(el, doc) || '').replace(/\\s+/g, ' ').trim().slice(0, 200),
      value: 'value' in el && typeof el.value === 'string' && !(isInput && el.type === 'password') ? el.value : undefined,
      visible,
      enabled,
      editable,
      checked: 'checked' in el ? Boolean(el.checked) : el.getAttribute?.('aria-checked') === 'true' ? true : undefined,
      x,
      y,
      width: rect.width,
      height: rect.height,
      centerX: x + rect.width / 2,
      centerY: y + rect.height / 2,
      frameOffsetX,
      frameOffsetY,
      token,
    };
  })()`;
}

export async function resolveWorkBrowserTarget(wc: WebContents, target: WorkBrowserTarget, options: LocatorResolveOptions): Promise<ResolvedElementInfo> {
  const timeoutMs = Math.max(100, Math.min(options.timeoutMs ?? 5_000, 30_000));
  const deadline = Date.now() + timeoutMs;
  const token = `loc-${randomBytes(6).toString('hex')}`;

  const resolvedRef = target.ref ? resolveSnapshotRefForTab(options.projectId, options.tabId, target.ref).resolvedRef : undefined;

  let lastError: { code: string; message: string } = { code: 'element_not_found', message: 'Element not found' };

  while (true) {
    if (typeof wc.isDestroyed === 'function' && wc.isDestroyed()) {
      throw Object.assign(new Error('Work browser tab webContents is no longer available'), { code: 'stale_webcontents' });
    }
    const script = buildLocateElementScript(target, resolvedRef, {
      scrollIntoView: options.scrollIntoView !== false,
      token,
    });
    const outcome = (await wc.executeJavaScript(script, true)) as ResolvedElementInfo & { error?: string; message?: string };

    if (!outcome.error) {
      if (options.requireVisible && !outcome.visible) {
        lastError = { code: 'target_not_visible', message: 'Target element is not visible' };
      } else if (options.requireEnabled && !outcome.enabled) {
        lastError = { code: 'target_disabled', message: 'target_disabled: Target element is disabled' };
      } else if (options.requireEditable && !outcome.editable) {
        lastError = { code: 'target_not_editable', message: 'target_not_editable: Target element is not an enabled editable field' };
      } else {
        return outcome;
      }
    } else {
      lastError = { code: outcome.error, message: outcome.message ?? outcome.error };
      // Stale refs and strict-mode violations never heal by waiting.
      if (outcome.error === 'stale_ref' || outcome.error === 'strict_mode_violation') {
        throw Object.assign(new Error(lastError.message), { code: lastError.code });
      }
    }

    if (Date.now() >= deadline) {
      throw Object.assign(new Error(lastError.message), { code: lastError.code });
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
}
