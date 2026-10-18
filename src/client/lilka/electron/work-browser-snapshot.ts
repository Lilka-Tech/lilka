import { randomUUID } from 'node:crypto';
import type { WebContents } from 'electron';

export type WorkBrowserSnapshotOptions = {
  interactive?: boolean;
  selector?: string;
  maxNodes?: number;
};

export type WorkBrowserSnapshotResult = {
  tree: string;
  url: string;
  title: string;
  refs: string[];
};

export function computeSnapshotDiff(previousTree: string, nextTree: string): string {
  if (!previousTree.trim()) return nextTree;
  const prevLines = previousTree.split('\n');
  const nextLines = nextTree.split('\n');
  const prevSet = new Set(prevLines);
  const nextSet = new Set(nextLines);
  const parts: string[] = [];
  for (const line of prevLines) {
    if (!nextSet.has(line)) parts.push(`- ${line}`);
  }
  for (const line of nextLines) {
    if (!prevSet.has(line)) parts.push(`+ ${line}`);
  }
  if (parts.length === 0) return '(no line changes)';
  return parts.join('\n');
}

export async function showRefAnnotationOverlay(wc: WebContents): Promise<void> {
  await wc.executeJavaScript(
    `(async () => {
      const existing = document.getElementById('lk-ref-overlay-root');
      if (existing) existing.remove();
      const root = document.createElement('div');
      root.id = 'lk-ref-overlay-root';
      root.setAttribute('data-lk-overlay', '1');
      root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;overflow:hidden;';
      const labeled = document.querySelectorAll('[data-lk-ref]');
      for (const el of labeled) {
        const ref = el.getAttribute('data-lk-ref');
        if (!ref) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 1 && rect.height < 1) continue;
        const badge = document.createElement('div');
        badge.textContent = ref;
        badge.style.cssText =
          'position:absolute;left:' + Math.max(0, rect.left) + 'px;top:' + Math.max(0, rect.top) + 'px;' +
          'font:11px/1.2 monospace;background:rgba(220,38,38,0.92);color:#fff;padding:1px 4px;border-radius:3px;' +
          'box-shadow:0 0 0 1px rgba(0,0,0,0.35);white-space:nowrap;';
        root.appendChild(badge);
        el.style.outline = '2px solid rgba(220,38,38,0.75)';
        el.style.outlineOffset = '1px';
      }
      document.documentElement.appendChild(root);
    })()`,
    true,
  );
}

export async function hideRefAnnotationOverlay(wc: WebContents): Promise<void> {
  await wc.executeJavaScript(
    `(async () => {
      document.getElementById('lk-ref-overlay-root')?.remove();
      for (const el of document.querySelectorAll('[data-lk-ref]')) {
        if (el instanceof HTMLElement) {
          el.style.outline = '';
          el.style.outlineOffset = '';
        }
      }
    })()`,
    true,
  );
}

export async function buildWorkBrowserSnapshot(wc: WebContents, options: WorkBrowserSnapshotOptions = {}): Promise<WorkBrowserSnapshotResult> {
  const interactive = options.interactive === true;
  const maxNodes = Math.max(1, Math.min(2000, Math.trunc(options.maxNodes ?? (interactive ? 400 : 800)) || 800));
  const selector = options.selector?.trim() ?? '';
  const generation = randomUUID();

  const payload = await wc.executeJavaScript(
    `(async () => {
      const maxNodes = ${maxNodes};
      const onlyInteractive = ${interactive ? 'true' : 'false'};
      const rootSelector = ${JSON.stringify(selector)};
      const root = rootSelector ? document.querySelector(rootSelector) : document.body;
      if (!root) throw new Error('selector not found: ' + rootSelector);
      function roleOf(el) {
        const explicit = el.getAttribute && el.getAttribute('role');
        if (explicit) return explicit;
        const tag = (el.tagName || '').toLowerCase();
        if (tag === 'button') return 'button';
        if (tag === 'a' && el.href) return 'link';
        if (tag === 'input') return 'textbox';
        if (tag === 'select') return 'combobox';
        if (tag === 'textarea') return 'textbox';
        return tag || 'generic';
      }
      function isInteractive(el) {
        const tag = (el.tagName || '').toLowerCase();
        if (['button','a','input','select','textarea','summary'].includes(tag) || el.isContentEditable) return true;
        if (el.getAttribute && el.getAttribute('tabindex') !== null) return true;
        if (el.getAttribute && el.getAttribute('role') === 'button') return true;
        return false;
      }
      for (const old of document.querySelectorAll('[data-lk-ref]')) old.removeAttribute('data-lk-ref');
      window.__lilkaSnapshotRefs = new Map();
      window.__lilkaSnapshotUrl = location.href;
      let counter = 0;
      const lines = [];
      const refs = [];
      function walk(el, depth) {
        if (!el || counter >= maxNodes) return;
        if (el.nodeType !== 1) return;
        const interactiveEl = isInteractive(el);
        if (onlyInteractive && !interactiveEl) {
          for (const child of el.children || []) walk(child, depth);
          return;
        }
        counter += 1;
        const ref = 's' + ${JSON.stringify(generation)} + '-e' + counter;
        window.__lilkaSnapshotRefs.set(ref, el);
        el.setAttribute('data-lk-ref', ref);
        refs.push(ref);
        const role = roleOf(el);
        const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.value || '').trim().slice(0, 120);
        lines.push('  '.repeat(Math.min(depth, 8)) + ref + ' ' + role + (name ? ' "' + name.replace(/"/g, "'") + '"' : ''));
        for (const child of el.children || []) walk(child, depth + 1);
      }
      walk(root, 0);
      return { tree: lines.join('\\n'), url: location.href, title: document.title || location.href, refs };
    })()`,
    true,
  );
  return payload as WorkBrowserSnapshotResult;
}
