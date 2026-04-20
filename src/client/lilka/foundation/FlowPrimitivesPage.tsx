import type { CSSProperties } from 'react';
import { AgentNode } from '../components/molecules/AgentNode';
import { EdgePath } from '../components/molecules/EdgePath';
import { MiniFlowPreview } from '../components/molecules/MiniFlowPreview';
import { ParallelContainer } from '../components/molecules/ParallelContainer';
import { TerminalNode } from '../components/molecules/TerminalNode';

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

const SAMPLE_AGENT_COLOR = 'oklch(0.62 0.16 280)';

/**
 * FlowPrimitivesPage — visual catalogue for the flow editor primitives.
 *
 * Not yet routed in `AppShell` — Round 3 (FE-C) will wire it in alongside the
 * Console editor view. For now the page lives at this path and is exported
 * for ad-hoc preview / Storybook-style verification.
 */
export function FlowPrimitivesPage() {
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
          <div style={{ fontWeight: 600, fontSize: 16, letterSpacing: -0.2 }}>lilka — flow primitives</div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
            AgentNode, TerminalNode, ParallelContainer, EdgePath, MiniFlowPreview — isolated visual catalogue.
          </div>
        </div>
      </header>

      {/* AgentNode */}
      <section style={sectionStyle}>
        <div style={labelStyle}>AgentNode</div>
        <div style={{ position: 'relative', height: 240, background: 'var(--lk-bg-2)', borderRadius: 8 }}>
          <AgentNode
            x={20}
            y={20}
            agentName="Scout"
            agentRole="Pesquisa de dados externos"
            agentColor={SAMPLE_AGENT_COLOR}
            agentAvatar="S"
            modelLabel="Sonnet 4.5"
            skillsCount={3}
            toolsCount={2}
            status="idle"
          />
          <AgentNode
            x={250}
            y={20}
            agentName="Analyst"
            agentRole="Sumariza relatórios"
            agentColor="oklch(0.62 0.16 130)"
            agentAvatar="A"
            modelLabel="GPT 4o"
            skillsCount={1}
            toolsCount={0}
            selected
            status="running"
          />
          <AgentNode
            x={480}
            y={20}
            agentName="Reviewer"
            agentRole="QA crítico"
            agentColor="oklch(0.6 0.16 30)"
            agentAvatar="R"
            modelLabel="Haiku"
            skillsCount={0}
            toolsCount={4}
            status="done"
          />
          <AgentNode
            x={20}
            y={130}
            agentName="Errored"
            agentRole="Falhou em retry"
            agentColor="oklch(0.6 0.16 0)"
            agentAvatar="E"
            modelLabel="Mistral"
            skillsCount={2}
            toolsCount={1}
            status="error"
          />
        </div>
      </section>

      {/* TerminalNode */}
      <section style={sectionStyle}>
        <div style={labelStyle}>TerminalNode</div>
        <div style={{ position: 'relative', height: 100, background: 'var(--lk-bg-2)', borderRadius: 8 }}>
          <TerminalNode x={20} y={20} kind="trigger" label="Trigger" subtitle="cron · 0 9 * * *" />
          <TerminalNode x={200} y={20} kind="output" label="Saída" subtitle="output/report.md" selected />
        </div>
      </section>

      {/* ParallelContainer */}
      <section style={sectionStyle}>
        <div style={labelStyle}>ParallelContainer</div>
        <div style={{ position: 'relative', height: 220, background: 'var(--lk-bg-2)', borderRadius: 8 }}>
          <ParallelContainer x={20} y={20} width={280} height={180} branches={2} joinKind="all" />
          <ParallelContainer x={340} y={20} width={280} height={180} branches={3} joinKind="first" />
        </div>
      </section>

      {/* EdgePath */}
      <section style={sectionStyle}>
        <div style={labelStyle}>EdgePath</div>
        <div
          style={{
            position: 'relative',
            height: 200,
            background: 'var(--lk-bg-2)',
            borderRadius: 8,
            overflow: 'hidden',
          }}
        >
          <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} role="img" aria-label="Exemplos de EdgePath">
            <title>Exemplos de EdgePath</title>
            <EdgePath from={{ x: 40, y: 40 }} to={{ x: 360, y: 100 }} fromBox={{ w: 200, h: 84 }} toBox={{ w: 200, h: 84 }} />
            <EdgePath from={{ x: 40, y: 40 }} to={{ x: 360, y: 40 }} fromBox={{ w: 200, h: 84 }} toBox={{ w: 200, h: 84 }} accent />
          </svg>
          <AgentNode
            x={40}
            y={40}
            agentName="From"
            agentRole="origem"
            agentColor={SAMPLE_AGENT_COLOR}
            agentAvatar="F"
            modelLabel="Sonnet"
            skillsCount={0}
            toolsCount={0}
          />
          <AgentNode
            x={360}
            y={40}
            agentName="To A"
            agentRole="destino normal"
            agentColor="oklch(0.6 0.14 175)"
            agentAvatar="A"
            modelLabel="Sonnet"
            skillsCount={0}
            toolsCount={0}
          />
          <AgentNode
            x={360}
            y={100}
            agentName="To B"
            agentRole="destino accent"
            agentColor="oklch(0.6 0.18 280)"
            agentAvatar="B"
            modelLabel="Sonnet"
            skillsCount={0}
            toolsCount={0}
          />
        </div>
      </section>

      {/* MiniFlowPreview */}
      <section style={sectionStyle}>
        <div style={labelStyle}>MiniFlowPreview</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 200px)', gap: 16 }}>
          {[1, 2, 4, 6].map((n) => (
            <div
              key={n}
              style={{
                background: 'var(--lk-panel)',
                border: '1px solid var(--lk-border)',
                borderRadius: 8,
                padding: 12,
              }}
            >
              <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginBottom: 6 }}>{n} agente(s)</div>
              <MiniFlowPreview agentsCount={n} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
