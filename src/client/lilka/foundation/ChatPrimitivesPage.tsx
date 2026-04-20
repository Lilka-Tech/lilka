import { type CSSProperties, useState } from 'react';
import { AgencyFlowInline } from '../components/molecules/AgencyFlowInline';
import { AgentAgencyPicker, type AgentAgencyPickerValue } from '../components/molecules/AgentAgencyPicker';
import { AgentMsg } from '../components/molecules/AgentMsg';
import { ConvItem } from '../components/molecules/ConvItem';
import { UserMsg } from '../components/molecules/UserMsg';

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

/**
 * ChatPrimitivesPage — visual catalogue for the chat-specific molecules
 * delivered in Round 2 (FE-E). Hardcoded props only — live tRPC integration
 * lives in the round-3 Chat view; the picker here calls the real endpoints
 * because they're cheap queries and useful for visual QA.
 */
export function ChatPrimitivesPage() {
  const [pickerValue, setPickerValue] = useState<AgentAgencyPickerValue | null>(null);
  const [activeConv, setActiveConv] = useState('c_1');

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
          <div style={{ fontWeight: 600, fontSize: 16, letterSpacing: -0.2 }}>lilka — chat primitives</div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
            UserMsg · AgentMsg · AgencyFlowInline · ConvItem · AgentAgencyPicker. Round-3 chat view will compose these.
          </div>
        </div>
      </header>

      <section style={sectionStyle}>
        <div style={labelStyle}>UserMsg</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 720 }}>
          <UserMsg text="Pesquise o mercado brasileiro de SUVs elétricos em 2024. Quero volumes, top players, preços médios e ponto de vista narrativo sobre adoção." />
          <UserMsg text="Ok, ajuste para focar apenas em BYD." authorInitials="CC" />
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>AgentMsg</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22, maxWidth: 720 }}>
          <AgentMsg
            agentName="Scout"
            agentColor="oklch(0.65 0.14 230)"
            agentAvatar="◐"
            handoff="Scout passou contexto para Quant e Narrative (em paralelo)"
            tools={[
              { name: 'fetch_url', input: '"anfavea.com.br/estatisticas/2024"', out: '4.2k linhas · extraindo SUV EV' },
              { name: 'web_search', input: '"BYD Dolphin vendas Brasil 2024"', out: '8 resultados primários' },
            ]}
            body={`Encontrei dados sólidos:

- **Volume 2024**: 21.4k unidades (+280% YoY)
- **Top players**: BYD (47%), Volvo (18%), GWM (12%)
- **Ticket médio**: R$ 280k
- **Concentração geográfica**: 87% em SP / RJ / MG`}
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <AgentMsg
              compact
              agentName="Quant"
              agentColor="oklch(0.62 0.15 150)"
              agentAvatar="◢"
              tools={[{ name: 'sql_exec', input: '"SELECT year, sum(units)…"', out: '4 rows · CAGR calculado' }]}
              body={`CAGR 2021→2024: **234%** (base pequena)

Projeção 2025: 38k-45k

Projeção 2027: 90-120k assumindo IPI zero`}
            />
            <AgentMsg
              compact
              agentName="Narrative"
              agentColor="oklch(0.62 0.16 40)"
              agentAvatar="◑"
              body={`Narrativa dominante: *"chinês barato que surpreende"*. Dores: rede de assistência, autonomia real. Em 2024 passou de "aposta" para "opção mainstream" entre classe A-B.`}
            />
          </div>

          <AgentMsg
            agentName="Scribe"
            agentColor="oklch(0.55 0.16 300)"
            agentAvatar="◉"
            tools={[{ name: 'save_doc', input: '"SUVs Elétricos BR 2024", md', out: '→ Notion/Research/SUVs-EV-2024' }]}
            body={`# SUVs Elétricos no Brasil — 2024

**TL;DR.** Mercado multiplicou 3.8× em um ano, consolidando-se em torno de BYD (47% share). Ticket médio de R$ 280k restringe adoção à classe A, mas tendência aponta democratização em 2025-27 se benefícios fiscais mantidos.

**Key findings**

1. Volume de 21.4k un. (+280% YoY), quase todo chinês
2. Infraestrutura de carregamento segue como principal gargalo
3. Narrativa mudou: de "aposta" para "mainstream" em classe A-B
4. Projeção conservadora: 38-45k em 2025`}
            cost="$0.83"
            tokens="18.4k"
            duration="58s"
          />
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>AgencyFlowInline</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 720 }}>
          <AgencyFlowInline agencyName="Market Research Deep Dive" agents={['Scout', 'Quant', 'Narrative', 'Scribe']} activeIdx={-1} />
          <AgencyFlowInline
            agencyName="Market Research Deep Dive"
            agents={['Scout', 'Quant', 'Narrative', 'Scribe']}
            activeIdx={2}
            metrics={{ duration: '1m 42s', cost: '$0.62' }}
          />
          <AgencyFlowInline
            agencyName="Market Research Deep Dive"
            agents={['Scout', 'Quant', 'Narrative', 'Scribe']}
            activeIdx={4}
            metrics={{ duration: '2m 08s', cost: '$0.94' }}
          />
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>ConvItem</div>
        <div style={{ width: 240, background: 'var(--lk-bg-2)', borderRadius: 8, padding: 6 }}>
          <ConvItem
            id="c_1"
            title="Electric SUVs Brasil 2024"
            agentOrAgencyName="Market Research Deep Dive"
            when="agora"
            kind="agency"
            active={activeConv === 'c_1'}
            onClick={() => setActiveConv('c_1')}
          />
          <ConvItem
            id="c_2"
            title="Refactor do payment service"
            agentOrAgencyName="Code Reviewer"
            when="há 2h"
            kind="agent"
            active={activeConv === 'c_2'}
            onClick={() => setActiveConv('c_2')}
          />
          <ConvItem
            id="c_3"
            title="Resumo ata conselho"
            agentOrAgencyName="Scribe"
            when="ontem"
            kind="agent"
            active={activeConv === 'c_3'}
            onClick={() => setActiveConv('c_3')}
          />
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={labelStyle}>AgentAgencyPicker (live tRPC)</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <AgentAgencyPicker value={pickerValue} onChange={setPickerValue} />
          <AgentAgencyPicker value={pickerValue} onChange={setPickerValue} compact />
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>
            value = {pickerValue ? `${pickerValue.kind}:${pickerValue.id.slice(0, 8)}…` : 'null'}
          </div>
        </div>
      </section>
    </div>
  );
}
