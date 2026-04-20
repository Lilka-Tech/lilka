import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Dot } from '@/client/lilka/components/atoms/Dot';
import { Icon, iconNames } from '@/client/lilka/components/atoms/Icon';
import { Kbd } from '@/client/lilka/components/atoms/Kbd';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';

type Theme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'lilka:theme';

function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setThemeState] = useState<Theme>(() => {
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      return stored === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {}
  }, [theme]);

  return [theme, setThemeState];
}

const sectionStyle: CSSProperties = {
  padding: '24px 28px',
  borderBottom: '1px solid var(--lk-divider)',
};

const labelStyle: CSSProperties = {
  fontSize: 10.5,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
  marginBottom: 12,
};

const swatchRowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))',
  gap: 8,
};

interface SwatchProps {
  name: string;
  varName: string;
}

function Swatch({ name, varName }: SwatchProps) {
  return (
    <div
      style={{
        background: 'var(--lk-panel)',
        border: '1px solid var(--lk-border)',
        borderRadius: 'var(--lk-r-md)',
        boxShadow: 'var(--lk-sh-1)',
        overflow: 'hidden',
      }}
    >
      <div style={{ height: 56, background: `var(${varName})` }} />
      <div style={{ padding: '6px 8px' }}>
        <div style={{ fontSize: 11, fontWeight: 600 }}>{name}</div>
        <div className="lk-mono" style={{ fontSize: 10, color: 'var(--lk-fg-3)' }}>
          {varName}
        </div>
      </div>
    </div>
  );
}

const NEUTRAL_TOKENS = [
  ['bg', '--lk-bg'],
  ['bg-2', '--lk-bg-2'],
  ['bg-3', '--lk-bg-3'],
  ['panel', '--lk-panel'],
  ['border', '--lk-border'],
  ['border-strong', '--lk-border-strong'],
  ['divider', '--lk-divider'],
] as const;

const FG_TOKENS = [
  ['fg', '--lk-fg'],
  ['fg-2', '--lk-fg-2'],
  ['fg-3', '--lk-fg-3'],
  ['fg-4', '--lk-fg-4'],
] as const;

const ACCENT_TOKENS = [
  ['accent', '--lk-accent'],
  ['accent-2', '--lk-accent-2'],
  ['accent-soft', '--lk-accent-soft'],
] as const;

const STATUS_TOKENS = [
  ['ok', '--lk-ok'],
  ['ok-soft', '--lk-ok-soft'],
  ['run', '--lk-run'],
  ['run-soft', '--lk-run-soft'],
  ['err', '--lk-err'],
  ['err-soft', '--lk-err-soft'],
  ['info', '--lk-info'],
  ['info-soft', '--lk-info-soft'],
] as const;

export function FoundationPage() {
  const [theme, setTheme] = useTheme();
  return (
    <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          padding: '20px 28px',
          borderBottom: '1px solid var(--lk-divider)',
          background: 'var(--lk-bg-2)',
        }}
      >
        <div
          style={{
            width: 28,
            height: 28,
            borderRadius: 6,
            background: 'var(--lk-accent)',
            color: '#fff',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <Icon name="Logo" size="lg" />
        </div>
        <div>
          <div style={{ fontWeight: 600, fontSize: 16, letterSpacing: -0.2 }}>lilka — foundation</div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Visual QA for design tokens, atoms, and base styles.</div>
        </div>
        <div style={{ flex: 1 }} />
        <div
          style={{
            display: 'flex',
            gap: 2,
            background: 'var(--lk-bg-3)',
            padding: 2,
            borderRadius: 'var(--lk-r-sm)',
            border: '1px solid var(--lk-border)',
          }}
        >
          {(['light', 'dark'] as const).map((t) => {
            const active = theme === t;
            return (
              <Button
                key={t}
                size="sm"
                onClick={() => setTheme(t)}
                style={{
                  background: active ? 'var(--lk-panel)' : 'transparent',
                  border: 'none',
                  boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                  fontWeight: active ? 600 : 500,
                }}
              >
                {t}
              </Button>
            );
          })}
        </div>
      </header>

      <section style={sectionStyle}>
        <div style={labelStyle}>Neutrals</div>
        <div style={swatchRowStyle}>
          {NEUTRAL_TOKENS.map(([n, v]) => (
            <Swatch key={v} name={n} varName={v} />
          ))}
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Foreground</div>
        <div style={swatchRowStyle}>
          {FG_TOKENS.map(([n, v]) => (
            <Swatch key={v} name={n} varName={v} />
          ))}
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Accent (lilás)</div>
        <div style={swatchRowStyle}>
          {ACCENT_TOKENS.map(([n, v]) => (
            <Swatch key={v} name={n} varName={v} />
          ))}
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Status</div>
        <div style={swatchRowStyle}>
          {STATUS_TOKENS.map(([n, v]) => (
            <Swatch key={v} name={n} varName={v} />
          ))}
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Buttons</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Button>Default</Button>
          <Button variant="primary">Primary</Button>
          <Button variant="accent">Accent</Button>
          <Button variant="ghost">Ghost</Button>
          <Button size="sm">Small</Button>
          <Tooltip label="Add">
            <Button iconOnly aria-label="add">
              <Icon name="Plus" />
            </Button>
          </Tooltip>
          <Tooltip label="Close">
            <Button iconOnly size="sm" aria-label="close">
              <Icon name="X" size="sm" />
            </Button>
          </Tooltip>
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Chips</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Chip>default</Chip>
          <Chip tone="accent">accent</Chip>
          <Chip tone="ok" leftIcon={<Dot status="ok" />}>
            ok
          </Chip>
          <Chip tone="run" leftIcon={<Dot status="run" />}>
            running
          </Chip>
          <Chip tone="err" leftIcon={<Dot status="err" />}>
            error
          </Chip>
          <Chip tone="info">info</Chip>
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Dots</div>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          <Dot />
          <Dot status="ok" />
          <Dot status="run" />
          <Dot status="err" />
          <Dot status="idle" />
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Keyboard hints</div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
          press
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
          to open command palette
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Icons</div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(8, minmax(0, 1fr))',
            gap: 8,
          }}
        >
          {iconNames.map((name) => (
            <div
              key={name}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
                padding: '12px 6px',
                background: 'var(--lk-panel)',
                border: '1px solid var(--lk-border)',
                borderRadius: 'var(--lk-r-md)',
                boxShadow: 'var(--lk-sh-1)',
              }}
            >
              <Icon name={name} size="lg" />
              <span className="lk-mono" style={{ fontSize: 10, color: 'var(--lk-fg-3)' }}>
                {name}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Tooltip</div>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', paddingTop: 12 }}>
          <Tooltip label="Hello, world!">
            <Button>Hover me</Button>
          </Tooltip>
          <Tooltip label="Settings">
            <Button iconOnly aria-label="settings">
              <Icon name="Settings" />
            </Button>
          </Tooltip>
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Typography</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: -0.4 }}>Inter — display 22 / 600</div>
          <div style={{ fontSize: 16, fontWeight: 600 }}>Inter — heading 16 / 600</div>
          <div style={{ fontSize: 13 }}>Inter — body 13 / 400 (base)</div>
          <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Inter — caption 11 / 400 muted</div>
          <div className="lk-mono" style={{ fontSize: 12 }}>
            JetBrains Mono — code 12 / 400
          </div>
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Dividers</div>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          left
          <hr className="lk-hr" style={{ flex: 1, margin: 0 }} />
          right
          <span className="lk-vr" style={{ height: 24 }} />
          end
        </div>
      </section>

      <footer style={{ padding: '16px 28px', color: 'var(--lk-fg-3)', fontSize: 11 }}>
        Phase 0 · foundation. Atoms, tokens, and theme switching working in isolation. Next: Phase 1 (React atoms wrappers), Phase 2 (molecules: Card, Field,
        Slider, AgentMsg, AgencyFlowInline, …).
      </footer>
    </div>
  );
}
