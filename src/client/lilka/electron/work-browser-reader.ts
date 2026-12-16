import type { WebContents } from 'electron';

export type WorkBrowserHtmlFormat = 'outer_html' | 'inner_html' | 'markdown' | 'text' | 'metadata';

export type WorkBrowserGetHtmlOptions = {
  selector?: string;
  ref?: string;
  format?: WorkBrowserHtmlFormat;
  stripScriptsAndStyles?: boolean;
  maxChars?: number;
  offset?: number;
};

export type WorkBrowserQueryElementsOptions = {
  selector?: string;
  ref?: string;
  role?: string;
  text?: string;
  limit?: number;
  includeHtml?: boolean;
  styles?: string[];
};

const DEFAULT_MAX_CHARS = 32_000;
const HARD_MAX_CHARS = 128_000;

export async function readWorkBrowserPageContent(wc: WebContents, options: WorkBrowserGetHtmlOptions = {}): Promise<Record<string, unknown>> {
  const format: WorkBrowserHtmlFormat = options.format ?? 'outer_html';
  const selector = options.selector?.trim() ?? '';
  const ref = options.ref?.trim() ?? '';
  const strip = options.stripScriptsAndStyles !== false;
  const maxChars = Math.max(500, Math.min(Math.trunc(options.maxChars ?? DEFAULT_MAX_CHARS) || DEFAULT_MAX_CHARS, HARD_MAX_CHARS));
  const offset = Math.max(0, Math.trunc(options.offset ?? 0) || 0);

  const result = (await wc.executeJavaScript(
    `(() => {
      const format = ${JSON.stringify(format)};
      const selector = ${JSON.stringify(selector)};
      const ref = ${JSON.stringify(ref)};
      const strip = ${strip ? 'true' : 'false'};
      const maxChars = ${maxChars};
      const offset = ${offset};

      let target = null;
      if (ref) {
        const mapped = window.__lilkaSnapshotRefs?.get(ref);
        if (!mapped || !mapped.isConnected) return { error: 'stale_ref' };
        target = mapped;
      } else if (selector) {
        target = document.querySelector(selector);
        if (!target) return { error: 'element_not_found', message: 'Selector not found: ' + selector };
      } else {
        target = format === 'inner_html' ? (document.body || document.documentElement) : document.documentElement;
      }

      const sliceText = (full) => {
        const totalChars = full.length;
        const content = full.slice(offset, offset + maxChars);
        const nextOffset = offset + content.length;
        const hasMore = nextOffset < totalChars;
        return {
          url: location.href,
          title: document.title || location.href,
          format,
          content,
          offset,
          totalChars,
          truncated: hasMore,
          hasMore,
          ...(hasMore ? { nextOffset } : {}),
        };
      };

      if (format === 'metadata') {
        const meta = {};
        for (const m of document.querySelectorAll('meta[name], meta[property]')) {
          const k = m.getAttribute('name') || m.getAttribute('property');
          const v = m.getAttribute('content');
          if (k && v) meta[k] = v.slice(0, 300);
        }
        const headings = Array.from(target.querySelectorAll('h1,h2,h3,h4,h5,h6')).slice(0, 100).map((h) => ({
          level: Number(h.tagName.slice(1)),
          text: (h.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 200),
        })).filter((h) => h.text);
        const links = Array.from(target.querySelectorAll('a[href]')).slice(0, 150).map((a) => ({
          text: (a.textContent || a.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().slice(0, 140),
          href: a.href || a.getAttribute('href') || '',
        }));
        const forms = Array.from(target.querySelectorAll('form')).slice(0, 25).map((form, index) => ({
          index,
          id: form.id || undefined,
          action: form.getAttribute('action') || '',
          method: (form.getAttribute('method') || 'GET').toUpperCase(),
          fields: Array.from(form.querySelectorAll('input,select,textarea,button')).slice(0, 40).map((f) => ({
            tag: f.tagName.toLowerCase(),
            type: f.getAttribute('type') || undefined,
            name: f.getAttribute('name') || f.id || undefined,
            placeholder: f.getAttribute('placeholder') || undefined,
            required: Boolean(f.required),
            disabled: Boolean(f.disabled),
            value: f.type === 'password' ? '[REDACTED]' : (typeof f.value === 'string' ? f.value.slice(0, 120) : undefined),
          })),
        }));
        const tables = Array.from(target.querySelectorAll('table')).slice(0, 15).map((table, index) => {
          const headers = Array.from(table.querySelectorAll('thead th, tr:first-child th')).slice(0, 20).map((th) => (th.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80));
          const rows = Array.from(table.querySelectorAll('tbody tr, tr')).slice(0, 30).map((tr) =>
            Array.from(tr.querySelectorAll('td,th')).slice(0, 20).map((cell) => (cell.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 120)),
          );
          return { index, headers, rowCount: table.querySelectorAll('tr').length, sampleRows: rows.slice(0, 10) };
        });
        const frames = Array.from(document.querySelectorAll('iframe')).slice(0, 30).map((f, index) => ({
          index,
          id: f.id || undefined,
          name: f.name || undefined,
          src: f.getAttribute('src') || '',
          title: f.getAttribute('title') || undefined,
        }));
        return {
          url: location.href,
          title: document.title || location.href,
          lang: document.documentElement.lang || undefined,
          format,
          meta,
          headings,
          links,
          forms,
          tables,
          frames,
        };
      }

      if (format === 'text') {
        const raw = (target.innerText || target.textContent || '').replace(/\\r\\n/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim();
        return sliceText(raw);
      }

      if (format === 'markdown') {
        const toMd = (node, depth = 0) => {
          if (!node || depth > 24) return '';
          if (node.nodeType === 3) return (node.textContent || '').replace(/\\s+/g, ' ');
          if (node.nodeType !== 1) return '';
          const tag = node.tagName.toLowerCase();
          if (['script', 'style', 'noscript', 'template', 'svg', 'head'].includes(tag)) return '';
          if (node.id === 'lk-ref-overlay-root') return '';
          const children = () => Array.from(node.childNodes).map((c) => toMd(c, depth + 1)).join('');
          if (/^h[1-6]$/.test(tag)) {
            const lvl = Number(tag.slice(1));
            const txt = children().trim();
            return txt ? '\\n\\n' + '#'.repeat(lvl) + ' ' + txt + '\\n\\n' : '';
          }
          if (tag === 'p') {
            const txt = children().trim();
            return txt ? '\\n\\n' + txt + '\\n\\n' : '';
          }
          if (tag === 'br') return '\\n';
          if (tag === 'hr') return '\\n\\n---\\n\\n';
          if (tag === 'pre') {
            const code = (node.textContent || '').trim();
            return code ? '\\n\\n\`\`\`\\n' + code + '\\n\`\`\`\\n\\n' : '';
          }
          if (tag === 'code') {
            const txt = (node.textContent || '').trim();
            return txt ? '\`' + txt + '\`' : '';
          }
          if (tag === 'a') {
            const txt = children().trim();
            const href = node.getAttribute('href') || '';
            if (!txt && !href) return '';
            return href ? '[' + (txt || href) + '](' + href + ')' : txt;
          }
          if (tag === 'li') {
            const txt = children().trim();
            return txt ? '\\n- ' + txt : '';
          }
          if (tag === 'blockquote') {
            const txt = children().trim();
            return txt ? '\\n\\n> ' + txt.replace(/\\n/g, '\\n> ') + '\\n\\n' : '';
          }
          if (tag === 'tr') {
            const cells = Array.from(node.children).map((c) => (c.textContent || '').replace(/\\s+/g, ' ').trim());
            return cells.length ? '\\n| ' + cells.join(' | ') + ' |' : '';
          }
          if (['div', 'section', 'article', 'main', 'header', 'footer', 'nav', 'ul', 'ol', 'table'].includes(tag)) {
            const txt = children().trim();
            return txt ? '\\n' + txt + '\\n' : '';
          }
          return children();
        };
        const md = toMd(target, 0).replace(/[ \\t]+\\n/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim();
        return sliceText(md);
      }

      const clone = target.cloneNode(true);
      if (strip && clone instanceof Element) {
        clone.querySelector('#lk-ref-overlay-root')?.remove();
        for (const unwanted of clone.querySelectorAll('script, style, noscript, template')) unwanted.remove();
        for (const svg of clone.querySelectorAll('svg')) {
          if ((svg.outerHTML || '').length > 512) {
            const placeholder = document.createComment('svg omitted');
            svg.replaceWith(placeholder);
          }
        }
      }
      const html = format === 'inner_html' ? (clone.innerHTML || '') : (clone.outerHTML || '');
      return sliceText(html);
    })()`,
    true,
  )) as Record<string, unknown>;

  if (result.error === 'stale_ref') {
    throw Object.assign(new Error('stale_ref: Take a new snapshot before reading HTML by ref'), { code: 'stale_ref' });
  }
  if (result.error === 'element_not_found') {
    throw Object.assign(new Error(String(result.message ?? 'Element not found')), { code: 'element_not_found' });
  }
  return result;
}

export async function queryWorkBrowserElements(wc: WebContents, options: WorkBrowserQueryElementsOptions = {}): Promise<Record<string, unknown>> {
  const selector = options.selector?.trim() ?? '';
  const ref = options.ref?.trim() ?? '';
  const role = options.role?.trim().toLowerCase() ?? '';
  const text = options.text?.trim().toLowerCase() ?? '';
  const limit = Math.max(1, Math.min(Math.trunc(options.limit ?? 25) || 25, 100));
  const includeHtml = options.includeHtml === true;
  const styles = Array.isArray(options.styles) ? options.styles.slice(0, 30) : [];

  if (!selector && !ref && !role && !text) {
    throw Object.assign(new Error('query_elements requires at least one of selector, ref, role, or text'), { code: 'execution_failed' });
  }

  return (await wc.executeJavaScript(
    `(() => {
      const selector = ${JSON.stringify(selector)};
      const ref = ${JSON.stringify(ref)};
      const roleFilter = ${JSON.stringify(role)};
      const textFilter = ${JSON.stringify(text)};
      const limit = ${limit};
      const includeHtml = ${includeHtml ? 'true' : 'false'};
      const styleNames = ${JSON.stringify(styles)};

      const candidates = [];
      if (ref) {
        const el = window.__lilkaSnapshotRefs?.get(ref);
        if (el && el.isConnected) candidates.push(el);
      } else if (selector) {
        candidates.push(...Array.from(document.querySelectorAll(selector)));
      } else {
        candidates.push(...Array.from(document.querySelectorAll('*')));
      }

      const roleOf = (el) => {
        const explicit = el.getAttribute?.('role');
        if (explicit) return explicit.toLowerCase();
        const tag = el.tagName.toLowerCase();
        if (tag === 'button') return 'button';
        if (tag === 'a' && el.hasAttribute('href')) return 'link';
        if (tag === 'input') return el.type === 'checkbox' ? 'checkbox' : el.type === 'radio' ? 'radio' : 'textbox';
        if (tag === 'textarea') return 'textbox';
        if (tag === 'select') return 'combobox';
        if (/^h[1-6]$/.test(tag)) return 'heading';
        return tag;
      };

      const matched = [];
      for (const el of candidates) {
        if (matched.length >= limit) break;
        if (!(el instanceof Element)) continue;
        if (el.id === 'lk-ref-overlay-root') continue;
        const r = roleOf(el);
        if (roleFilter && r !== roleFilter) continue;
        const txt = (el.innerText || el.textContent || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
        if (textFilter && !txt.toLowerCase().includes(textFilter)) continue;

        const rect = el.getBoundingClientRect();
        const cs = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
        const visible = Boolean(
          !el.hidden &&
          (!cs || (cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity || '1') > 0)) &&
          (rect.width > 0 || rect.height > 0),
        );
        const attrs = {};
        for (const attr of Array.from(el.attributes || []).slice(0, 25)) {
          if (attr.name === 'data-lk-ref' || attr.name === 'data-lk-short-ref') continue;
          attrs[attr.name] = attr.value.slice(0, 200);
        }
        const computedStyles = styleNames.length > 0 && cs
          ? Object.fromEntries(styleNames.map((prop) => [prop, cs.getPropertyValue(prop)]))
          : undefined;
        const isPassword = el instanceof HTMLInputElement && el.type === 'password';
        matched.push({
          index: matched.length,
          ref: el.getAttribute('data-lk-ref') || undefined,
          shortRef: el.getAttribute('data-lk-short-ref') || undefined,
          tag: el.tagName.toLowerCase(),
          role: r,
          text: txt.slice(0, 300),
          value: 'value' in el && typeof el.value === 'string' ? (isPassword ? '[REDACTED]' : el.value.slice(0, 300)) : undefined,
          visible,
          enabled: !el.disabled && el.getAttribute('aria-disabled') !== 'true',
          checked: 'checked' in el ? Boolean(el.checked) : el.getAttribute('aria-checked') === 'true' ? true : undefined,
          attributes: attrs,
          boundingBox: {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          },
          ...(includeHtml ? { outerHTML: (el.outerHTML || '').slice(0, 4000) } : {}),
          ...(computedStyles ? { computedStyles } : {}),
        });
      }

      return {
        url: location.href,
        totalMatched: matched.length,
        elements: matched,
      };
    })()`,
    true,
  )) as Record<string, unknown>;
}
