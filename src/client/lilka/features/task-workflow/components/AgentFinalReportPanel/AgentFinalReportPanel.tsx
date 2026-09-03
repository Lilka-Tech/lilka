import { type CSSProperties, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { buildMarkdownComponents } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';

export interface AgentFinalReportPanelProps {
  report: string;
  emptyWhenMissing?: boolean;
}

const panelStyle: CSSProperties = {
  padding: 12,
  border: '1px solid color-mix(in oklab, var(--lk-accent) 30%, var(--lk-border))',
  borderRadius: 8,
  background: 'color-mix(in oklab, var(--lk-accent) 6%, var(--lk-bg-2))',
};

const markdownBodyStyle: CSSProperties = {
  fontSize: 12.5,
  lineHeight: 1.55,
  color: 'var(--lk-fg)',
  overflowWrap: 'anywhere',
};

export function AgentFinalReportPanel({ report, emptyWhenMissing = false }: AgentFinalReportPanelProps) {
  const markdownComponents = useMemo(() => buildMarkdownComponents(false), []);
  const hasReport = Boolean(report?.trim());

  if (!hasReport && !emptyWhenMissing) return null;

  return (
    <div style={panelStyle}>
      <div
        style={{
          fontSize: 10,
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: 0.3,
          color: 'var(--lk-accent)',
          marginBottom: 8,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <Icon name="File" size="sm" />
        Status final do agente
      </div>

      {hasReport ? (
        <div style={markdownBodyStyle}>
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
            {report}
          </ReactMarkdown>
        </div>
      ) : (
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>Nenhum relatório final foi gerado para esta execução.</div>
      )}
    </div>
  );
}
