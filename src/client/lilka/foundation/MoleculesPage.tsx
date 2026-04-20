import { type CSSProperties, useState } from 'react';
import { BlinkDots } from '../components/molecules/BlinkDots';
import { Breadcrumb } from '../components/molecules/Breadcrumb';
import { Card } from '../components/molecules/Card';
import { Field } from '../components/molecules/Field';
import { inputStyle } from '../components/molecules/inputStyle';
import { Kv } from '../components/molecules/Kv';
import { Row } from '../components/molecules/Row';
import { Slider } from '../components/molecules/Slider';
import { Stat } from '../components/molecules/Stat';
import { StatusChip, type StatusKind } from '../components/molecules/StatusChip';
import { Toggle } from '../components/molecules/Toggle';
import { TopBar, type TopBarTabDef } from '../components/molecules/TopBar';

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

const TABS: TopBarTabDef[] = [
  { id: 'config', label: 'Configuração', icon: 'Settings' },
  { id: 'prompt', label: 'System Prompt', icon: 'Prompt' },
  { id: 'skills', label: 'Skills & Tools', icon: 'Tool', count: 4 },
  { id: 'playground', label: 'Playground', icon: 'Play' },
  { id: 'runs', label: 'Runs', icon: 'List', count: 12 },
];

const STATUSES: StatusKind[] = ['done', 'running', 'queued', 'error', 'skipped'];

export function MoleculesPage() {
  const [tab, setTab] = useState<string>('config');
  const [toggle, setToggle] = useState(true);
  const [temp, setTemp] = useState(0.6);
  const [topP, setTopP] = useState(0.95);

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
            fontWeight: 700,
            fontStyle: 'italic',
          }}
        >
          L
        </div>
        <div>
          <div style={{ fontWeight: 600, fontSize: 16, letterSpacing: -0.2 }}>lilka — molecules</div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
            Visual catalogue of base molecules. Some atom usages are placeholder HTML/CSS until FE-A's React atoms land.
          </div>
        </div>
      </header>

      <section style={sectionStyle}>
        <div style={labelStyle}>Card</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <Card
            title="Identidade"
            subtitle="Como o agente aparece no marketplace"
            right={
              <button type="button" className="lk-btn lk-sm lk-ghost">
                Editar
              </button>
            }
          >
            <Row label="Nome">
              <input defaultValue="Scout" style={inputStyle} />
            </Row>
            <Row label="Papel">
              <input defaultValue="Pesquisador" style={inputStyle} />
            </Row>
          </Card>
          <Card title="Sem padding" pad={false}>
            <div style={{ padding: '14px 16px 10px' }}>
              <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: -0.5 }}>284</div>
              <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
                execuções · <span style={{ color: 'var(--lk-ok)' }}>+12%</span>
              </div>
            </div>
          </Card>
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Field</div>
        <div style={{ display: 'grid', gap: 12, maxWidth: 480 }}>
          <Field label="System prompt">
            <textarea
              rows={3}
              defaultValue="Você é um pesquisador especializado..."
              style={{ ...inputStyle, height: 'auto', padding: 10, resize: 'vertical' }}
            />
          </Field>
          <Field
            label="Modelo"
            right={
              <button type="button" className="lk-btn lk-sm lk-ghost">
                Trocar
              </button>
            }
          >
            <input defaultValue="claude-sonnet-4.5" style={inputStyle} />
          </Field>
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Slider</div>
        <div style={{ display: 'grid', gap: 4, maxWidth: 360 }}>
          <Slider label="Temperatura" value={temp} max={1} step={0.05} help="Mais alto = mais criativo." onChange={setTemp} />
          <Slider label="Top P" value={topP} max={1} step={0.01} onChange={setTopP} />
          <Slider label="Max tokens" value={8000} max={16000} step={500} format={(v) => Number(v).toLocaleString()} />
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Toggle</div>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          <Toggle on={toggle} onChange={setToggle} />
          <span style={{ fontSize: 12 }}>{toggle ? 'on' : 'off'}</span>
          <Toggle on={false} disabled />
          <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>disabled</span>
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Row</div>
        <div style={{ maxWidth: 460 }}>
          <Row label="Custo máx">
            <input defaultValue="$1.00" style={{ ...inputStyle, width: 100 }} />
          </Row>
          <Row label="Tokens máx">
            <input defaultValue="50000" style={{ ...inputStyle, width: 140 }} />
          </Row>
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Stat</div>
        <div style={{ display: 'flex', gap: 24 }}>
          <Stat label="execuções" value="2,481" />
          <Stat label="custo médio" value="$0.07" />
          <Stat label="latência" value="38s" />
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Kv</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 240 }}>
          <Kv k="modelo" v="Claude 4.5" />
          <Kv k="temp" v={0.6} />
          <Kv k="msgs" v={5} />
          <Kv k="tokens" v="3,842" />
          <Kv k="custo" v="$0.031" />
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>Breadcrumb</div>
        <Breadcrumb items={['Agências', 'Market Research', 'Scout', 'Configuração']} />
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>TopBar</div>
        <div
          style={{
            border: '1px solid var(--lk-border)',
            borderRadius: 'var(--lk-r-md)',
            overflow: 'hidden',
          }}
        >
          <TopBar
            title={
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontWeight: 600 }}>Scout</span>
                <span className="lk-chip">v1.4</span>
              </div>
            }
            tabs={TABS}
            activeTab={tab}
            onTabChange={setTab}
            right={
              <>
                <button type="button" className="lk-btn lk-sm lk-ghost">
                  Duplicar
                </button>
                <button type="button" className="lk-btn lk-sm lk-primary">
                  Salvar
                </button>
              </>
            }
          />
        </div>
        <div style={{ marginTop: 8, fontSize: 11, color: 'var(--lk-fg-3)' }}>
          tab atual: <code className="lk-mono">{tab}</code>
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>StatusChip</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {STATUSES.map((s) => (
            <StatusChip key={s} status={s} />
          ))}
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>BlinkDots</div>
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
          streaming
          <BlinkDots />
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>inputStyle constant</div>
        <input placeholder="campo padrão" style={inputStyle} />
      </section>

      <footer style={{ padding: '16px 28px', color: 'var(--lk-fg-3)', fontSize: 11 }}>
        Fase 2 · moléculas. 12 moléculas-base prontas. Atoms (FE-A) integrados via classes CSS compartilhadas por enquanto e serão substituídos por componentes
        React quando forem publicados.
      </footer>
    </div>
  );
}
