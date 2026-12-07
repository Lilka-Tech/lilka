import { expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Guards the design-token bridge: a `var(--token)` that is never defined makes
// the whole declaration invalid at computed-value time, which fails silently
// (the exact class of bug this suite was created to catch).
//
// Runtime tokens are injected from TS (inline styles) rather than declared in
// CSS, so they are explicitly allowed here. Add a prefix only for a value that
// is genuinely written at runtime.
const RUNTIME_TOKEN_PREFIXES = [
  '--lk-chat-', // ConversationReadabilityContext
  '--mouse-', // SpotlightCard pointer position
  '--lk-titlebar-', // measured chrome
  '--lk-right-sidebar-',
  '--lk-left-sidebar-',
  '--lk-control-', // form-controls.css local custom properties
  '--lk-select-',
];

const CLIENT_ROOT = path.resolve(import.meta.dir, '../../../../src/client/lilka');

function walk(dir: string, filter: (file: string) => boolean, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, filter, acc);
    else if (filter(entry.name)) acc.push(full);
  }
  return acc;
}

const stripCssComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

function collectCssTokens() {
  const defined = new Set<string>();
  const referenced = new Map<string, string[]>();
  for (const file of walk(CLIENT_ROOT, (name) => name.endsWith('.css'))) {
    const css = stripCssComments(readFileSync(file, 'utf8'));
    const relative = path.relative(CLIENT_ROOT, file);
    for (const match of css.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) defined.add(match[1]);
    for (const match of css.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)) {
      const list = referenced.get(match[1]) ?? [];
      list.push(relative);
      referenced.set(match[1], list);
    }
  }
  return { defined, referenced };
}

function collectTailwindReferences() {
  const config = readFileSync(path.join(CLIENT_ROOT, 'tailwind.config.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return new Set([...config.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)].map((match) => match[1]));
}

/** `var(--…)` used from TS/TSX inline styles; template-composed names end in `-` and are skipped. */
function collectComponentReferences() {
  const referenced = new Map<string, string[]>();
  for (const file of walk(CLIENT_ROOT, (name) => name.endsWith('.ts') || name.endsWith('.tsx'))) {
    const source = readFileSync(file, 'utf8');
    const relative = path.relative(CLIENT_ROOT, file);
    for (const match of source.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)) {
      if (match[1].endsWith('-')) continue;
      const list = referenced.get(match[1]) ?? [];
      list.push(relative);
      referenced.set(match[1], list);
    }
  }
  return referenced;
}

const isRuntime = (token: string) => RUNTIME_TOKEN_PREFIXES.some((prefix) => token.startsWith(prefix));

it('every CSS custom property referenced in stylesheets is defined (or runtime-injected)', () => {
  const { defined, referenced } = collectCssTokens();
  const missing = [...referenced.entries()]
    .filter(([token]) => !defined.has(token) && !isRuntime(token))
    .map(([token, files]) => `${token} (used in ${[...new Set(files)].slice(0, 3).join(', ')})`);
  expect(missing).toEqual([]);
});

it('every token consumed by tailwind.config.ts is defined', () => {
  const { defined } = collectCssTokens();
  const missing = [...collectTailwindReferences()].filter((token) => !defined.has(token) && !isRuntime(token));
  expect(missing).toEqual([]);
});

it('every CSS custom property referenced from components is defined (or runtime-injected)', () => {
  const { defined } = collectCssTokens();
  const missing = [...collectComponentReferences().entries()]
    .filter(([token]) => !defined.has(token) && !isRuntime(token))
    .map(([token, files]) => `${token} (used in ${[...new Set(files)].slice(0, 3).join(', ')})`);
  expect(missing).toEqual([]);
});
