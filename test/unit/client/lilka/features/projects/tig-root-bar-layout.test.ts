import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8');

describe('TIG Root bottom bar layout', () => {
  it('keeps the TIG label separate from the fixed-size layer icon', () => {
    const component = read('src/client/lilka/features/projects/components/TigRootBar/TigRootBar.tsx');

    expect(component).toContain('className="lk-electron-bottombar__tig-label"');
    expect(component).not.toContain('className="lk-electron-bottombar__tig-root-icon" aria-hidden="true">TIG</span>');
  });

  it('lets the Root selector shrink without consuming the status area', () => {
    const css = read('src/client/lilka/globals.css');
    const selectorRule = css.match(/\.lk-electron-bottombar__tig-root-select \{([^}]*)\}/)?.[1] ?? '';
    const statusRule = css.match(/\.lk-electron-bottombar__tig-empty-detail \{([^}]*)\}/)?.[1] ?? '';

    expect(selectorRule).toContain('min-width: 0');
    expect(selectorRule).toContain('width: auto');
    expect(selectorRule).toContain('flex: 1 1 150px');
    expect(statusRule).toContain('flex: 0 0 auto');
  });
});
