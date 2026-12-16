import { randomBytes } from 'node:crypto';
import type { WebContents } from 'electron';
import { ensureCdpDomain, sendCdpCommand } from './work-browser-cdp';
import type { WorkBrowserSnapshotRefMeta } from './work-browser-tab-state';

export type WorkBrowserSnapshotMode = 'aria' | 'dom' | 'text';

export type WorkBrowserSnapshotOptions = {
  interactive?: boolean;
  selector?: string;
  within?: string;
  find?: string;
  mode?: WorkBrowserSnapshotMode;
  maxNodes?: number;
  includeIframes?: boolean;
};

export type WorkBrowserSnapshotResult = {
  tree: string;
  url: string;
  title: string;
  refs: string[];
  generation: string;
  mode: WorkBrowserSnapshotMode;
  refsMeta?: WorkBrowserSnapshotRefMeta[];
};

const COMPACT_REF_REGEX = /^s[0-9a-f-]{6,36}-e[1-9][0-9]*$/;

export function isValidSnapshotRef(ref: string): boolean {
  return COMPACT_REF_REGEX.test(ref);
}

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

function filterTreeByFind(tree: string, find: string): string {
  const needle = find.trim().toLowerCase();
  if (!needle) return tree;
  const lines = tree.split('\n');
  const matched = new Set<number>();
  const indentOf = (line: string) => line.length - line.trimStart().length;

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].toLowerCase().includes(needle)) {
      matched.add(i);
      let currentIndent = indentOf(lines[i]);
      for (let j = i - 1; j >= 0 && currentIndent > 0; j--) {
        const ind = indentOf(lines[j]);
        if (ind < currentIndent) {
          matched.add(j);
          currentIndent = ind;
        }
      }
    }
  }
  if (matched.size === 0) return `(no nodes matching "${find}")`;
  return [...matched]
    .sort((a, b) => a - b)
    .map((idx) => lines[idx])
    .join('\n');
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
        const shortRef = el.getAttribute('data-lk-short-ref') || el.getAttribute('data-lk-ref');
        if (!shortRef) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 1 && rect.height < 1) continue;
        if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) continue;
        const badge = document.createElement('div');
        badge.textContent = shortRef;
        badge.style.cssText =
          'position:absolute;left:' + Math.max(0, Math.min(rect.left, window.innerWidth - 36)) + 'px;top:' + Math.max(0, Math.min(rect.top, window.innerHeight - 16)) + 'px;' +
          'font:700 10px/1.2 monospace;background:rgba(220,38,38,0.94);color:#fff;padding:1px 4px;border-radius:3px;' +
          'box-shadow:0 1px 2px rgba(0,0,0,0.45);white-space:nowrap;';
        root.appendChild(badge);
        if (el instanceof HTMLElement) {
          el.dataset.lkPrevOutline = el.style.outline || '';
          el.dataset.lkPrevOutlineOffset = el.style.outlineOffset || '';
          el.style.outline = '2px solid rgba(220,38,38,0.78)';
          el.style.outlineOffset = '1px';
        }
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
          el.style.outline = el.dataset.lkPrevOutline ?? '';
          el.style.outlineOffset = el.dataset.lkPrevOutlineOffset ?? '';
          delete el.dataset.lkPrevOutline;
          delete el.dataset.lkPrevOutlineOffset;
        }
      }
    })()`,
    true,
  );
}

type RawAxNode = {
  nodeId: string;
  ignored?: boolean;
  role?: { value?: string };
  name?: { value?: string };
  value?: { value?: unknown };
  properties?: Array<{ name: string; value?: { value?: unknown } }>;
  childIds?: string[];
  backendDOMNodeId?: number;
};

const INTERACTIVE_AX_ROLES = new Set([
  'button',
  'link',
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'option',
  'checkbox',
  'radio',
  'switch',
  'slider',
  'spinbutton',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'treeitem',
]);

async function buildCdpAriaSnapshot(
  wc: WebContents,
  generation: string,
  options: { interactive: boolean; maxNodes: number; find: string; includeIframes: boolean },
): Promise<WorkBrowserSnapshotResult | null> {
  const axEnabled = await ensureCdpDomain(wc, 'Accessibility');
  if (!axEnabled) return null;

  try {
    const response = await sendCdpCommand<{ nodes?: RawAxNode[] }>(wc, 'Accessibility.getFullAXTree', {});
    const nodes = Array.isArray(response?.nodes) ? response.nodes : [];
    if (nodes.length === 0) return null;

    const byId = new Map<string, RawAxNode>();
    for (const node of nodes) byId.set(node.nodeId, node);
    const root = nodes[0];
    if (!root) return null;

    let counter = 0;
    const lines: string[] = [];
    const refs: string[] = [];
    const refsMeta: WorkBrowserSnapshotRefMeta[] = [];

    const propValue = (node: RawAxNode, name: string): unknown => node.properties?.find((p) => p.name === name)?.value?.value;

    const walk = (nodeId: string, depth: number) => {
      if (counter >= options.maxNodes) return;
      const node = byId.get(nodeId);
      if (!node) return;
      const role = String(node.role?.value ?? '').toLowerCase();
      const name = String(node.name?.value ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140);
      const interactiveEl = INTERACTIVE_AX_ROLES.has(role);

      if (node.ignored || role === 'none' || role === 'presentation' || role === 'inlinetextbox') {
        for (const childId of node.childIds ?? []) walk(childId, depth);
        return;
      }

      if (options.interactive && !interactiveEl) {
        for (const childId of node.childIds ?? []) walk(childId, depth);
        return;
      }

      if (role === 'generic' && !name && !interactiveEl) {
        for (const childId of node.childIds ?? []) walk(childId, depth);
        return;
      }

      counter += 1;
      const shortRef = `e${counter}`;
      const ref = `s${generation}-${shortRef}`;
      refs.push(ref);
      refsMeta.push({
        ref,
        shortRef,
        ...(typeof node.backendDOMNodeId === 'number' ? { backendNodeId: node.backendDOMNodeId } : {}),
        role: role || 'generic',
        name,
      });

      const flags: string[] = [`[ref=${shortRef}]`];
      if (propValue(node, 'disabled') === true) flags.push('[disabled]');
      if (propValue(node, 'checked') === 'true' || propValue(node, 'checked') === true) flags.push('[checked]');
      if (propValue(node, 'selected') === true) flags.push('[selected]');
      if (propValue(node, 'required') === true) flags.push('[required]');
      if (propValue(node, 'focused') === true) flags.push('[focused]');
      const expanded = propValue(node, 'expanded');
      if (typeof expanded === 'boolean') flags.push(`[expanded=${expanded}]`);
      const level = propValue(node, 'level');
      if (typeof level === 'number') flags.push(`[level=${level}]`);
      const value = node.value?.value;
      if (typeof value === 'string' && value.trim() && value.trim() !== name) {
        flags.push(`[value="${value.trim().slice(0, 80).replace(/"/g, "'")}"]`);
      }

      const indent = '  '.repeat(Math.min(depth, 8));
      lines.push(`${indent}- ${role || 'node'}${name ? ` "${name.replace(/"/g, "'")}"` : ''} ${flags.join(' ')}`);

      for (const childId of node.childIds ?? []) walk(childId, depth + 1);
    };

    walk(root.nodeId, 0);

    // Sync DOM map in-page for backwards compatibility with ref-action and SoM overlay.
    const url = typeof wc.getURL === 'function' ? wc.getURL() : '';
    const title = typeof wc.getTitle === 'function' ? wc.getTitle() : url;
    await syncCdpRefsToDomMap(wc, generation, refsMeta).catch(() => undefined);

    let tree = lines.join('\n');
    if (options.find) tree = filterTreeByFind(tree, options.find);

    return {
      tree,
      url,
      title: title || url,
      refs,
      generation: `s${generation}`,
      mode: 'aria',
      refsMeta,
    };
  } catch {
    return null;
  }
}

async function syncCdpRefsToDomMap(wc: WebContents, generation: string, refsMeta: WorkBrowserSnapshotRefMeta[]): Promise<void> {
  await wc.executeJavaScript(
    `(() => {
      for (const old of document.querySelectorAll('[data-lk-ref]')) {
        old.removeAttribute('data-lk-ref');
        old.removeAttribute('data-lk-short-ref');
      }
      window.__lilkaSnapshotRefs = new Map();
      window.__lilkaSnapshotGeneration = ${JSON.stringify(`s${generation}`)};
      window.__lilkaSnapshotUrl = location.href;
    })()`,
    true,
  );
  // Best-effort attach backendDOMNodeId nodes (capped to first 250 interactive/indexed refs for speed)
  const sample = refsMeta.filter((m) => typeof m.backendNodeId === 'number').slice(0, 250);
  if (sample.length === 0) return;
  await ensureCdpDomain(wc, 'DOM');
  await ensureCdpDomain(wc, 'Runtime');
  for (const item of sample) {
    try {
      const resolved = await sendCdpCommand<{ object?: { objectId?: string } }>(wc, 'DOM.resolveNode', {
        backendNodeId: item.backendNodeId,
      });
      const objectId = resolved.object?.objectId;
      if (!objectId) continue;
      await sendCdpCommand(wc, 'Runtime.callFunctionOn', {
        objectId,
        functionDeclaration: `function(ref, shortRef) {
          if (this && this.nodeType === 1) {
            window.__lilkaSnapshotRefs = window.__lilkaSnapshotRefs || new Map();
            window.__lilkaSnapshotRefs.set(ref, this);
            window.__lilkaSnapshotRefs.set(shortRef, this);
            this.setAttribute('data-lk-ref', ref);
            this.setAttribute('data-lk-short-ref', shortRef);
          }
        }`,
        arguments: [{ value: item.ref }, { value: item.shortRef }],
      });
      await sendCdpCommand(wc, 'Runtime.releaseObject', { objectId }).catch(() => undefined);
    } catch {
      /* ignore detached node */
    }
  }
}

export async function buildWorkBrowserSnapshot(wc: WebContents, options: WorkBrowserSnapshotOptions = {}): Promise<WorkBrowserSnapshotResult> {
  const interactive = options.interactive === true;
  const maxNodes = Math.max(1, Math.min(2000, Math.trunc(options.maxNodes ?? (interactive ? 400 : 800)) || 800));
  const selector = (options.within ?? options.selector)?.trim() ?? '';
  const find = options.find?.trim() ?? '';
  const mode: WorkBrowserSnapshotMode = options.mode ?? (selector ? 'dom' : 'aria');
  const generation = randomBytes(4).toString('hex');

  // Prefer native CDP AX tree when no DOM subtree selector is requested and mode is 'aria'.
  if (mode === 'aria' && !selector) {
    const cdpResult = await buildCdpAriaSnapshot(wc, generation, {
      interactive,
      maxNodes,
      find,
      includeIframes: options.includeIframes !== false,
    });
    if (cdpResult) return cdpResult;
  }

  const payload = await wc.executeJavaScript(
    `(async () => {
      const maxNodes = ${maxNodes};
      const onlyInteractive = ${interactive ? 'true' : 'false'};
      const rootSelector = ${JSON.stringify(selector)};
      const mode = ${JSON.stringify(mode)};
      const includeIframes = ${options.includeIframes !== false ? 'true' : 'false'};
      let root = document.body;
      if (rootSelector) {
        if (/^(?:s[0-9a-f-]{6,36}-)?e[1-9][0-9]*$/.test(rootSelector) && window.__lilkaSnapshotRefs?.has(rootSelector)) {
          root = window.__lilkaSnapshotRefs.get(rootSelector);
        } else {
          root = document.querySelector(rootSelector);
        }
      }
      if (!root) throw new Error('selector not found: ' + rootSelector);

      if (mode === 'text') {
        const text = (root.innerText || root.textContent || '').replace(/\\n{3,}/g, '\\n\\n').trim().slice(0, 60000);
        return { tree: text, url: location.href, title: document.title || location.href, refs: [], refsMeta: [] };
      }

      function isVisible(el) {
        if (el === document.body || el === document.documentElement) return true;
        if (el.hidden || el.getAttribute?.('aria-hidden') === 'true') return false;
        const style = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
        if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
        return true;
      }

      function roleOf(el) {
        const explicit = el.getAttribute && el.getAttribute('role');
        if (explicit) return explicit;
        const tag = (el.tagName || '').toLowerCase();
        if (tag === 'button') return 'button';
        if (tag === 'a' && el.href) return 'link';
        if (tag === 'input') {
          const t = (el.type || 'text').toLowerCase();
          if (t === 'checkbox') return 'checkbox';
          if (t === 'radio') return 'radio';
          if (t === 'submit' || t === 'button' || t === 'reset') return 'button';
          if (t === 'search') return 'searchbox';
          return 'textbox';
        }
        if (tag === 'select') return 'combobox';
        if (tag === 'textarea') return 'textbox';
        if (/^h[1-6]$/.test(tag)) return 'heading';
        if (tag === 'nav') return 'navigation';
        if (tag === 'main') return 'main';
        if (tag === 'form') return 'form';
        if (tag === 'img') return 'img';
        return tag || 'generic';
      }

      function isInteractive(el) {
        const tag = (el.tagName || '').toLowerCase();
        if (['button','a','input','select','textarea','summary','details'].includes(tag) || el.isContentEditable) return true;
        const tabindex = el.getAttribute && el.getAttribute('tabindex');
        if (tabindex !== null && tabindex !== '-1') return true;
        const role = (el.getAttribute && el.getAttribute('role') || '').toLowerCase();
        if (['button','link','textbox','checkbox','radio','switch','tab','menuitem','combobox','option','slider'].includes(role)) return true;
        return false;
      }

      function ownLabel(el) {
        const aria = el.getAttribute?.('aria-label') || el.getAttribute?.('title') || el.getAttribute?.('placeholder') || el.getAttribute?.('alt');
        if (aria && aria.trim()) return aria.trim().slice(0, 140);
        const labelledBy = el.getAttribute?.('aria-labelledby');
        if (labelledBy) {
          const txt = labelledBy.split(/\\s+/).map((id) => document.getElementById(id)?.textContent?.trim() || '').filter(Boolean).join(' ');
          if (txt) return txt.slice(0, 140);
        }
        if (el.id) {
          const lbl = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
          if (lbl?.textContent?.trim()) return lbl.textContent.trim().slice(0, 140);
        }
        const tag = (el.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return '';
        let direct = '';
        for (const child of el.childNodes || []) {
          if (child.nodeType === 3) direct += (child.textContent || '') + ' ';
        }
        direct = direct.replace(/\\s+/g, ' ').trim();
        if (direct) return direct.slice(0, 140);
        if (isInteractive(el)) {
          return (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 140);
        }
        return '';
      }

      for (const old of document.querySelectorAll('[data-lk-ref]')) {
        old.removeAttribute('data-lk-ref');
        old.removeAttribute('data-lk-short-ref');
      }
      window.__lilkaSnapshotRefs = new Map();
      window.__lilkaSnapshotGeneration = ${JSON.stringify(`s${generation}`)};
      window.__lilkaSnapshotUrl = location.href;
      let counter = 0;
      const lines = [];
      const refs = [];
      const refsMeta = [];

      function walk(el, depth) {
        if (!el || counter >= maxNodes) return;
        if (el.nodeType !== 1) return;
        const tag = (el.tagName || '').toLowerCase();
        if (['script', 'style', 'noscript', 'template', 'meta', 'link'].includes(tag)) return;
        if (el.id === 'lk-ref-overlay-root') return;
        if (!isVisible(el)) return;

        const interactiveEl = isInteractive(el);
        if (onlyInteractive && !interactiveEl) {
          for (const child of el.children || []) walk(child, depth);
          if (el.shadowRoot) {
            for (const child of el.shadowRoot.children || []) walk(child, depth);
          }
          if (includeIframes && tag === 'iframe') {
            try {
              if (el.contentDocument?.body) walk(el.contentDocument.body, depth + 1);
            } catch {}
          }
          return;
        }

        counter += 1;
        const shortRef = 'e' + counter;
        const ref = 's' + ${JSON.stringify(generation)} + '-' + shortRef;
        window.__lilkaSnapshotRefs.set(ref, el);
        window.__lilkaSnapshotRefs.set(shortRef, el);
        el.setAttribute('data-lk-ref', ref);
        el.setAttribute('data-lk-short-ref', shortRef);
        refs.push(ref);

        const role = roleOf(el);
        const name = ownLabel(el);
        refsMeta.push({ ref, shortRef, role, name });

        const flags = ['[ref=' + shortRef + ']'];
        if (el.disabled || el.getAttribute?.('aria-disabled') === 'true') flags.push('[disabled]');
        if (el.checked || el.getAttribute?.('aria-checked') === 'true') flags.push('[checked]');
        if (el.required) flags.push('[required]');
        const expanded = el.getAttribute?.('aria-expanded');
        if (expanded === 'true' || expanded === 'false') flags.push('[expanded=' + expanded + ']');
        if ((tag === 'input' || tag === 'textarea' || tag === 'select') && el.type !== 'password' && el.value) {
          flags.push('[value="' + String(el.value).slice(0, 80).replace(/"/g, "'") + '"]');
        }
        if (tag === 'a' && el.getAttribute('href')) {
          flags.push('[href="' + String(el.getAttribute('href')).slice(0, 100).replace(/"/g, "'") + '"]');
        }

        lines.push('  '.repeat(Math.min(depth, 8)) + ref + ' ' + role + (name ? ' "' + name.replace(/"/g, "'") + '"' : '') + ' ' + flags.join(' '));

        for (const child of el.children || []) walk(child, depth + 1);
        if (el.shadowRoot) {
          for (const child of el.shadowRoot.children || []) walk(child, depth + 1);
        }
        if (includeIframes && tag === 'iframe') {
          try {
            if (el.contentDocument?.body) walk(el.contentDocument.body, depth + 1);
          } catch {}
        }
      }
      walk(root, 0);
      return { tree: lines.join('\\n'), url: location.href, title: document.title || location.href, refs, refsMeta };
    })()`,
    true,
  );

  const raw = payload as { tree: string; url: string; title: string; refs: string[]; refsMeta?: WorkBrowserSnapshotRefMeta[] };
  return {
    tree: find ? filterTreeByFind(raw.tree, find) : raw.tree,
    url: raw.url,
    title: raw.title,
    refs: raw.refs,
    generation: `s${generation}`,
    mode,
    refsMeta: raw.refsMeta,
  };
}
