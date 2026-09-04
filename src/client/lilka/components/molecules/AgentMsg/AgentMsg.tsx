import { memo, useId, useMemo, useState } from 'react';
import type { Components } from 'react-markdown';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AcpUserPromptCard } from '@/client/lilka/features/chat/components/AcpUserPromptCard';
import { extractStructuredToolErrorMessage } from '../../../utils/infer-tool-output-status';
import { stripInlineReasoningTags } from '../../../utils/reasoningText';
import { Chip } from '../../atoms/Chip';
import { Icon } from '../../atoms/Icon';
import { messageContentToText, type RenderableMessageContent } from '../MessageContent';
import { StreamingIndicator, type StreamingPhase } from '../StreamingIndicator';
import { type AgentMsgPart, type AgentMsgToolCall, buildMarkdownComponents } from './AgentMsg.helpers';
import { CodeModeHtmlPreview, parseHtmlRenderMarker } from './CodeModeHtmlPreview';

export type { AgentMsgPart, AgentMsgToolCall } from './AgentMsg.helpers';

function formatUsdCost(costUsd: number): string {
  const value = costUsd;
  if (value === 0) return '$0.00';
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

export interface AgentMsgProps {
  /** Display name (header bold). */
  agentName: string;
  /** OKLCH (or any CSS) colour for the avatar tile. */
  agentColor: string;
  /** Single glyph rendered inside the avatar tile. */
  agentAvatar: string;
  /** Markdown body — rendered via `react-markdown` + `remark-gfm`. */
  body: RenderableMessageContent;
  /** Legacy aggregate tool calls. New responses should use ordered `parts`. */
  tools?: AgentMsgToolCall[];
  /** Ordered response parts, preserving text/tool/reasoning sequence. */
  parts?: AgentMsgPart[];
  /** Optional handoff banner text (e.g. "Scout passou contexto para Quant"). */
  handoff?: string;
  /** Footer monospace metrics. */
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    cachedInputTokens?: number;
    reasoningTokens?: number;
    costUsd?: number;
    costStatus?: 'local' | 'calculated' | 'unavailable';
    contextWindow?: number;
    effectiveContextWindow?: number;
  } | null;
  duration?: string;
  /** Reduces font size — used inside multi-column grids. */
  compact?: boolean;
  /** Groups ordered parts by agent name for agency conversations. */
  groupByAgent?: boolean;
  /** Hides avatar and agent name header — used when agent identity is irrelevant. */
  hideIdentity?: boolean;
  /** Shows a single activity indicator below partial content while the stream is active. */
  isStreaming?: boolean;
  /** When true, the stream is paused waiting for an ACP user prompt answer. */
  awaitingUserPrompt?: boolean;
}

/**
 * AgentMsg — agent reply bubble: avatar + name + tool calls toggle + markdown
 * body + handoff banner + operational footer metrics.
 * Mirrors mock `AgentMsg` (chat-mode.jsx:186-239) but renders markdown via
 * `react-markdown` (the mock used inline regex string replacement, which is
 * unsafe and not flexible enough for full GFM support).
 */
export const AgentMsg = memo(function AgentMsg({
  agentName,
  agentColor,
  agentAvatar,
  body,
  tools = [],
  parts,
  handoff,
  usage,
  duration,
  compact = false,
  groupByAgent = false,
  hideIdentity = false,
  isStreaming = false,
  awaitingUserPrompt = false,
}: AgentMsgProps) {
  const markdownComponents = useMemo(() => buildMarkdownComponents(compact), [compact]);
  const displayBody = stripInlineReasoningTags(messageContentToText(body));
  const renderParts = useMemo(() => buildRenderParts(parts, displayBody, tools), [parts, displayBody, tools]);
  const displayAgentName = agentName.trim() || 'Agente';

  const tokenInfo = useMemo(() => {
    if (!usage) return null;
    const inputTokens = usage.inputTokens ?? 0;
    const outputTokens = usage.outputTokens ?? 0;
    const total = usage.totalTokens ?? inputTokens + outputTokens;
    if (total === 0) return null;

    const fmt = (value: number) => new Intl.NumberFormat('pt-BR').format(value);
    const tooltipParts: string[] = [];
    if (inputTokens > 0) {
      let input = `${fmt(inputTokens)} de entrada`;
      if (usage.cachedInputTokens) input += ` (${fmt(usage.cachedInputTokens)} cache)`;
      tooltipParts.push(input);
    }
    if (outputTokens > 0) {
      let output = `${fmt(outputTokens)} de saída`;
      if (usage.reasoningTokens) output += ` (${fmt(usage.reasoningTokens)} raciocínio)`;
      tooltipParts.push(output);
    }
    tooltipParts.push(`${fmt(total)} total`);
    if (usage.contextWindow) {
      tooltipParts.push(`Janela de contexto: ${fmt(usage.contextWindow)}`);
    }
    if (usage.effectiveContextWindow && usage.effectiveContextWindow !== usage.contextWindow) {
      tooltipParts.push(`Limite efetivo: ${fmt(usage.effectiveContextWindow)}`);
    }
    const costStatus = usage.costStatus ?? (usage.costUsd != null ? 'calculated' : 'unavailable');
    const costLabel = costStatus === 'local' ? 'Local' : costStatus === 'calculated' ? formatUsdCost(usage.costUsd ?? 0) : 'Custo indisponível';
    tooltipParts.push(
      costStatus === 'local' ? 'Execução local, sem cobrança por token' : costStatus === 'calculated' ? `Custo estimado: ${costLabel}` : costLabel,
    );

    const labelParts: string[] = [];
    if (inputTokens > 0 || outputTokens > 0) {
      labelParts.push(`${fmt(inputTokens)} in · ${fmt(outputTokens)} out`);
    }
    labelParts.push(`${fmt(total)} tok`, costLabel);

    return {
      label: labelParts.join(' · '),
      tooltip: tooltipParts.join('\n'),
      cost: costLabel,
    };
  }, [usage]);

  const content = (
    <>
      {groupByAgent && renderParts.some((part) => getPartAgentName(part)) ? (
        <AgentPartGroups
          parts={renderParts}
          compact={compact}
          markdownComponents={markdownComponents}
          isStreaming={isStreaming}
          awaitingUserPrompt={awaitingUserPrompt}
          tools={tools}
        />
      ) : (
        <OrderedParts
          parts={renderParts}
          compact={compact}
          markdownComponents={markdownComponents}
          isStreaming={isStreaming}
          awaitingUserPrompt={awaitingUserPrompt}
          tools={tools}
        />
      )}

      {handoff && (
        <div
          style={{
            marginTop: 8,
            maxWidth: '100%',
            padding: '4px 8px',
            background: 'var(--lk-accent-soft)',
            color: 'var(--lk-accent)',
            borderRadius: 5,
            fontSize: 11,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            overflowWrap: 'anywhere',
          }}
        >
          <Icon name="Split" size="sm" />
          <span style={{ minWidth: 0 }} dir="auto">
            {handoff}
          </span>
        </div>
      )}

      {(tokenInfo || duration) && (
        <div
          style={{
            marginTop: 6,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: 10.5,
            color: 'var(--lk-fg-3)',
            fontFamily: 'var(--lk-ff-mono)',
          }}
        >
          {duration && <span title={`Duração: ${duration}`}>{duration}</span>}
          {tokenInfo && (
            <span title={tokenInfo.tooltip} style={{ cursor: 'help' }}>
              {tokenInfo.label}
            </span>
          )}
        </div>
      )}
    </>
  );

  if (hideIdentity) {
    return (
      <article aria-label="Resposta do assistente" style={{ minWidth: 0, maxWidth: '100%' }}>
        <div style={{ minWidth: 0, maxWidth: '100%' }}>{content}</div>
      </article>
    );
  }

  return (
    <article aria-label={`Resposta de ${displayAgentName}`} style={{ display: 'flex', gap: 12, minWidth: 0, maxWidth: '100%' }}>
      <div
        style={{
          width: 26,
          height: 26,
          borderRadius: 5,
          background: agentColor,
          color: '#fff',
          display: 'grid',
          placeItems: 'center',
          fontSize: 14,
          fontFamily: 'var(--lk-ff-mono)',
          flexShrink: 0,
        }}
        aria-hidden="true"
        title={displayAgentName}
      >
        {agentAvatar}
      </div>

      <div style={{ flex: 1, minWidth: 0, maxWidth: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4, minWidth: 0 }}>
          <span
            style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600, fontSize: 12.5 }}
            title={displayAgentName}
            dir="auto"
          >
            {displayAgentName}
          </span>
          <Chip style={{ fontSize: 10, height: 16, flexShrink: 0 }}>agente</Chip>
        </div>
        {content}
      </div>
    </article>
  );
});

function buildRenderParts(parts: AgentMsgPart[] | undefined, displayBody: string, tools: AgentMsgToolCall[]): AgentMsgPart[] {
  const meaningfulParts = parts?.filter((part) => {
    if (part.type === 'tool-call' || part.type === 'activity' || part.type === 'acp-user-prompt') return true;
    return part.text.trim().length > 0;
  });
  if (meaningfulParts?.length) return meaningfulParts;
  const result: AgentMsgPart[] = [];
  if (displayBody.trim()) result.push({ type: 'text', text: displayBody });
  for (const toolCall of tools) {
    result.push({ type: 'tool-call', toolCall });
  }
  return result;
}

function deriveStreamingPhase(parts: AgentMsgPart[], tools: AgentMsgToolCall[], awaitingUserPrompt = false): { phase: StreamingPhase; toolName?: string } {
  if (awaitingUserPrompt) return { phase: 'awaiting-user' };
  const activeCompaction = parts.findLast(
    (part) => part.type === 'activity' && part.activity.kind === 'context-compaction' && part.activity.status === 'running',
  );
  if (activeCompaction) return { phase: 'compacting' };
  const lastTool = tools[tools.length - 1];
  if (lastTool && !lastTool.out && lastTool.status !== 'done' && lastTool.status !== 'error') {
    return { phase: 'tool-calling', toolName: lastTool.name };
  }
  const hasActiveReasoning = parts.some((p) => p.type === 'reasoning' && p.isActive);
  const hasText = parts.some((p) => p.type === 'text' && p.text.trim().length > 0);
  if (hasActiveReasoning && !hasText) return { phase: 'reasoning' };
  if (hasText) return { phase: 'generating' };
  return { phase: 'connecting' };
}

function OrderedParts({
  parts,
  compact,
  markdownComponents,
  isStreaming,
  awaitingUserPrompt = false,
  tools,
}: {
  parts: AgentMsgPart[];
  compact: boolean;
  markdownComponents: Components;
  isStreaming: boolean;
  awaitingUserPrompt?: boolean;
  tools?: AgentMsgToolCall[];
}) {
  const { phase, toolName } = deriveStreamingPhase(parts, tools ?? [], awaitingUserPrompt);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      {parts.map((part, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: ordered stream parts are append-only
        <PartView key={index} part={part} compact={compact} markdownComponents={markdownComponents} isStreaming={isStreaming && index === parts.length - 1} />
      ))}
      {isStreaming && <StreamingIndicator phase={phase} toolName={toolName} />}
    </div>
  );
}

function AgentPartGroups({
  parts,
  compact,
  markdownComponents,
  isStreaming,
  awaitingUserPrompt = false,
  tools,
}: {
  parts: AgentMsgPart[];
  compact: boolean;
  markdownComponents: Components;
  isStreaming: boolean;
  awaitingUserPrompt?: boolean;
  tools?: AgentMsgToolCall[];
}) {
  const groups = groupPartsByAgent(parts);
  const { phase, toolName } = deriveStreamingPhase(parts, tools ?? [], awaitingUserPrompt);
  return (
    <div
      style={{
        overflowX: groups.length > 1 ? 'auto' : 'visible',
        paddingBottom: groups.length > 1 ? 4 : 0,
        maxWidth: '100%',
        touchAction: groups.length > 1 ? 'pan-x' : undefined,
      }}
    >
      <div style={{ display: 'flex', gap: 10, width: 'max-content', maxWidth: groups.length === 1 ? '100%' : undefined }}>
        {groups.map((group) => (
          <div
            key={group.name}
            style={{
              flex: groups.length === 1 ? '1 1 auto' : '0 0 min(540px, 82vw)',
              minWidth: groups.length === 1 ? 0 : 320,
              maxWidth: groups.length === 1 ? '100%' : 540,
              border: '1px solid var(--lk-border)',
              borderRadius: 8,
              padding: 10,
              background: 'var(--lk-bg-2)',
            }}
          >
            <div
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: 'var(--lk-fg-2)',
                marginBottom: 8,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={group.name}
              dir="auto"
            >
              {group.name}
            </div>
            <OrderedParts parts={group.parts} compact={compact} markdownComponents={markdownComponents} isStreaming={false} />
          </div>
        ))}
      </div>
      {isStreaming && <StreamingIndicator phase={phase} toolName={toolName} />}
    </div>
  );
}

function PartView({
  part,
  compact,
  markdownComponents,
  isStreaming,
}: {
  part: AgentMsgPart;
  compact: boolean;
  markdownComponents: Components;
  isStreaming?: boolean;
}) {
  if (part.type === 'tool-call') return <ToolCallPart toolCall={part.toolCall} />;
  if (part.type === 'activity') return <ActivityPart activity={part.activity} />;
  if (part.type === 'acp-user-prompt') {
    return <AcpUserPromptCard prompt={part.prompt} disabled onSubmit={() => undefined} />;
  }
  if (part.type === 'reasoning') return <ReasoningPart text={part.text} isActive={part.isActive} />;
  return <ResponsePart text={part.text} compact={compact} markdownComponents={markdownComponents} isStreaming={isStreaming} />;
}

function ActivityPart({ activity }: { activity: Extract<AgentMsgPart, { type: 'activity' }>['activity'] }) {
  const statusLabel = activity.status === 'running' ? 'em andamento' : activity.status === 'done' ? 'concluída' : 'falhou';
  const detail =
    activity.status === 'running'
      ? 'O Lilka está resumindo o histórico para liberar espaço na janela do modelo.'
      : activity.status === 'done'
        ? 'O contexto foi reduzido e a execução continuará automaticamente.'
        : activity.error || 'A compactação não produziu um contexto utilizável.';
  return (
    <div style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: '9px 10px', background: 'var(--lk-bg-2)', fontSize: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 650 }}>
        <Icon name="Minimize" size="sm" />
        <span>Compressão de contexto</span>
        <span style={{ color: activity.status === 'error' ? 'var(--lk-err)' : 'var(--lk-fg-3)', fontWeight: 400 }}>· {statusLabel}</span>
      </div>
      <div style={{ marginTop: 4, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>{detail}</div>
      {activity.status === 'done' && activity.summary && (
        <details style={{ marginTop: 8 }}>
          <summary style={{ cursor: 'pointer', color: 'var(--lk-fg-2)', fontWeight: 600 }}>
            {activity.fallbackUsed ? 'Contexto de fallback usado' : 'Contexto resumido pelo modelo'}
          </summary>
          <pre style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: 'var(--lk-fg-2)', font: 'inherit' }}>
            {activity.summary}
          </pre>
        </details>
      )}
    </div>
  );
}

function splitAtLastNewline(text: string): [string, string] {
  const lastNl = text.lastIndexOf('\n');
  if (lastNl === -1) return ['', text];
  return [text.slice(0, lastNl), text.slice(lastNl + 1)];
}

const MemoizedMarkdown = memo(function MemoizedMarkdown({ content, components }: { content: string; components: Components }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {content}
    </ReactMarkdown>
  );
});

function ResponsePart({
  text,
  compact,
  markdownComponents,
  isStreaming,
}: {
  text: string;
  compact: boolean;
  markdownComponents: Components;
  isStreaming?: boolean;
}) {
  const displayText = stripInlineReasoningTags(text).trim();
  const [completedText, activeLine] = useMemo(() => (isStreaming ? splitAtLastNewline(displayText) : [displayText, '']), [displayText, isStreaming]);
  return (
    <div
      style={{
        border: '1px solid var(--lk-border)',
        background: 'var(--lk-panel)',
        borderRadius: 8,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          minHeight: 30,
          padding: '6px 10px',
          borderBottom: '1px solid var(--lk-border)',
          background: 'var(--lk-bg-2)',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          color: 'var(--lk-fg-3)',
          fontSize: 11,
          fontWeight: 600,
        }}
      >
        <Icon name="Prompt" size="sm" />
        Resposta
      </div>
      <div
        style={{
          padding: compact ? '9px 10px' : '11px 12px',
          fontSize: compact ? 12 : 13.5,
          lineHeight: 1.7,
          color: 'var(--lk-fg)',
          minWidth: 0,
          maxWidth: '100%',
          overflowWrap: 'anywhere',
        }}
        dir="auto"
      >
        {displayText ? (
          isStreaming ? (
            <>
              {completedText && <MemoizedMarkdown content={completedText} components={markdownComponents} />}
              {activeLine && (
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                  {activeLine}
                </ReactMarkdown>
              )}
            </>
          ) : (
            <MemoizedMarkdown content={displayText} components={markdownComponents} />
          )
        ) : (
          <span style={{ color: 'var(--lk-fg-3)' }}>Resposta sem texto visível.</span>
        )}
      </div>
    </div>
  );
}

function ToolCallPart({ toolCall }: { toolCall: AgentMsgToolCall }) {
  const detailsId = useId();
  const [open, setOpen] = useState(false);
  const failure = describeToolFailure(toolCall);
  const status = describeToolStatus(toolCall, failure);
  const toolName = toolCall.name.trim() || 'ferramenta';
  const tone = failure ? 'var(--lk-err)' : toolCall.status === 'done' || toolCall.out ? 'var(--lk-ok)' : 'var(--lk-info)';
  const htmlRender = useMemo(() => parseHtmlRenderMarker(toolCall.out), [toolCall.out]);
  const hasInput = hasMeaningfulToolPayload(toolCall.input);
  return (
    <div
      style={{
        border: `1px solid ${failure ? 'color-mix(in oklab, var(--lk-err) 35%, var(--lk-border))' : 'var(--lk-border)'}`,
        background: failure ? 'var(--lk-err-soft)' : 'var(--lk-bg-2)',
        borderRadius: 6,
        fontFamily: 'var(--lk-ff-mono)',
        fontSize: 11,
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        style={{
          width: '100%',
          border: 0,
          background: 'transparent',
          color: 'var(--lk-fg-2)',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 8px',
          textAlign: 'left',
          cursor: 'pointer',
          fontFamily: 'inherit',
          fontSize: 11,
          minHeight: 44,
        }}
        aria-expanded={open}
        aria-controls={detailsId}
        aria-label={`${open ? 'Ocultar' : 'Mostrar'} detalhes da ferramenta ${toolName}`}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            minWidth: 0,
            color: tone,
            flex: '1 1 auto',
          }}
        >
          <Icon name={failure ? 'Flag' : 'Tool'} size="sm" />
          <b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={toolName}>
            {toolName}
          </b>
        </span>
        <span style={{ color: failure ? 'var(--lk-err)' : 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff)', whiteSpace: 'nowrap', flexShrink: 0 }}>{status}</span>
        <Icon name="Chev" size="sm" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.12s', flexShrink: 0 }} />
      </button>
      {htmlRender && (
        <details open style={{ borderTop: '1px solid var(--lk-border)' }}>
          <summary
            style={{
              padding: '6px 8px',
              fontSize: 11,
              color: 'var(--lk-fg-3)',
              cursor: 'pointer',
              fontFamily: 'var(--lk-ff)',
              userSelect: 'none',
            }}
          >
            HTML Preview
          </summary>
          <CodeModeHtmlPreview html={htmlRender.html} title={htmlRender.title} />
        </details>
      )}
      {open && (
        <div id={detailsId} style={{ borderTop: '1px solid var(--lk-border)', padding: 8, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          {failure && <ToolRecoveryPanel failure={failure} />}
          {hasInput ? (
            <ToolPayload label="Entrada" value={toolCall.input} />
          ) : (
            <AcpToolMetadata toolCall={toolCall} />
          )}
          {toolCall.out && !htmlRender && <ToolPayload label="Saída" value={toolCall.out} />}
        </div>
      )}
    </div>
  );
}

function ToolRecoveryPanel({ failure }: { failure: ToolFailure }) {
  return (
    <div
      style={{
        border: '1px solid color-mix(in oklab, var(--lk-err) 30%, var(--lk-border))',
        background: 'var(--lk-panel)',
        borderRadius: 6,
        padding: 8,
        color: 'var(--lk-fg-2)',
        fontFamily: 'var(--lk-ff)',
        fontSize: 11.5,
        lineHeight: 1.45,
        minWidth: 0,
      }}
      role="status"
    >
      <div style={{ color: 'var(--lk-fg)', fontWeight: 650, marginBottom: 4 }}>A ferramenta falhou</div>
      <div style={{ overflowWrap: 'anywhere' }}>{failure.what}</div>
      <div style={{ marginTop: 4, overflowWrap: 'anywhere' }}>{failure.why}</div>
      <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button type="button" className="lk-btn lk-sm" onClick={() => navigateWorkspace('/logs')} style={{ minHeight: 44 }}>
          <Icon name="File" size="sm" /> Abrir logs
        </button>
        <button type="button" className="lk-btn lk-ghost lk-sm" onClick={() => navigateWorkspace('/agents')} style={{ minHeight: 44 }}>
          <Icon name="Settings" size="sm" /> Abrir configuração
        </button>
      </div>
      <div style={{ marginTop: 6, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>{failure.next}</div>
    </div>
  );
}

function ToolPayload({ label, value }: { label: string; value: string }) {
  const formattedValue = formatToolPayload(value);
  return (
    <section style={{ border: '1px solid var(--lk-border-strong)', borderRadius: 6, overflow: 'hidden', background: 'var(--lk-panel)' }}>
      <div
        style={{
          padding: '6px 9px',
          borderBottom: '1px solid var(--lk-border-strong)',
          background: 'var(--lk-bg-3)',
          color: 'var(--lk-fg)',
          fontFamily: 'var(--lk-ff)',
          fontSize: 12,
          fontWeight: 700,
        }}
      >
        {label} da ferramenta
      </div>
      <pre
        style={{
          margin: 0,
          padding: '9px 10px',
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          wordBreak: 'break-word',
          maxHeight: 180,
          overflowY: 'auto',
          color: 'var(--lk-fg-2)',
        }}
        dir="auto"
      >
        {formattedValue || 'Sem dados.'}
      </pre>
    </section>
  );
}

function hasMeaningfulToolPayload(value: string): boolean {
  const normalized = value.trim();
  return normalized !== '' && normalized !== '{}' && normalized !== 'null' && normalized !== 'undefined';
}

function AcpToolMetadata({ toolCall }: { toolCall: AgentMsgToolCall }) {
  const [mcpServer, mcpTool] = toolCall.name.includes('/') ? toolCall.name.split('/', 2) : [null, toolCall.name];
  return (
    <div style={{ color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff)', fontSize: 11.5, lineHeight: 1.45 }}>
      {mcpServer ? (
        <div>
          MCP <b style={{ color: 'var(--lk-fg-2)' }}>{mcpServer}</b> · ferramenta <b style={{ color: 'var(--lk-fg-2)' }}>{mcpTool}</b>
        </div>
      ) : (
        <div>
          Ferramenta <b style={{ color: 'var(--lk-fg-2)' }}>{toolCall.name}</b>
        </div>
      )}
      {toolCall.acpKind ? <div style={{ marginTop: 4 }}>Tipo ACP: {toolCall.acpKind}</div> : null}
      <div style={{ marginTop: 6 }}>
        O provedor ACP não enviou os argumentos desta chamada. Quando a Lilka executa a ferramenta localmente (arquivos, terminal ou MCP observado), os args aparecem aqui.
      </div>
    </div>
  );
}

function formatToolPayload(value: string): string {
  const normalized = value.trim();
  if (!normalized) return '';
  try {
    return JSON.stringify(JSON.parse(normalized), null, 2);
  } catch {
    return value;
  }
}

function ReasoningPart({ text, isActive }: { text: string; isActive?: boolean }) {
  const detailsId = useId();
  const [open, setOpen] = useState(false);
  return (
    <div style={{ border: '1px solid var(--lk-border)', borderRadius: 6, background: 'var(--lk-bg-2)' }}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="lk-btn lk-ghost lk-sm"
        style={{ width: '100%', justifyContent: 'flex-start', fontSize: 11, color: 'var(--lk-fg-3)', minHeight: 44 }}
        aria-expanded={open}
        aria-controls={detailsId}
        aria-label={`${open ? 'Ocultar' : 'Mostrar'} raciocínio${isActive ? ' em andamento' : ''}`}
      >
        <Icon name="Sparkles" size="sm" />
        Raciocínio{isActive ? ' em andamento' : ''}
        <span style={{ flex: 1 }} />
        <Icon name="Chev" size="sm" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.12s' }} />
      </button>
      {open && (
        <pre
          id={detailsId}
          style={{
            margin: 0,
            padding: 8,
            maxHeight: 220,
            overflowY: 'auto',
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            wordBreak: 'break-word',
            fontSize: 11,
            color: 'var(--lk-fg-2)',
          }}
          dir="auto"
          aria-live={isActive ? 'polite' : undefined}
        >
          {text || 'Sem detalhes de raciocínio.'}
        </pre>
      )}
    </div>
  );
}

function groupPartsByAgent(parts: AgentMsgPart[]): Array<{ name: string; parts: AgentMsgPart[] }> {
  const groups: Array<{ name: string; parts: AgentMsgPart[] }> = [];
  const byName = new Map<string, AgentMsgPart[]>();
  for (const part of parts) {
    const name = getPartAgentName(part) ?? 'Agente';
    const existing = byName.get(name);
    if (existing) {
      existing.push(part);
      continue;
    }
    const groupParts = [part];
    byName.set(name, groupParts);
    groups.push({ name, parts: groupParts });
  }
  return groups;
}

function getPartAgentName(part: AgentMsgPart): string | null | undefined {
  if (part.type === 'tool-call') return part.agentName ?? part.toolCall.agentName;
  if (part.type === 'acp-user-prompt') return undefined;
  return part.agentName;
}

interface ToolFailure {
  label: string;
  what: string;
  why: string;
  next: string;
}

function describeToolStatus(toolCall: AgentMsgToolCall, failure: ToolFailure | null): string {
  if (failure) return failure.label;
  if (toolCall.status === 'done') return 'concluída';
  if (toolCall.status === 'running') return 'executando';
  if (toolCall.out) return 'concluída';
  return 'executando';
}

function describeToolFailure(toolCall: AgentMsgToolCall): ToolFailure | null {
  const message = toolCall.errorMessage ?? extractStructuredToolErrorMessage(toolCall.out);
  if (toolCall.status !== 'error' && toolCall.status !== 'denied') return null;
  if (!message && toolCall.status !== 'denied') return null;
  const normalized = `${toolCall.status ?? ''} ${message ?? ''}`.toLowerCase();
  const label = toolCall.status === 'denied' || normalized.includes('denied') || normalized.includes('permission') ? 'bloqueada' : 'falhou';
  const why =
    label === 'bloqueada'
      ? 'Provável causa: permissão de ferramenta negada, credencial ausente ou política do agente bloqueando a chamada.'
      : normalized.includes('timeout') || normalized.includes('timed out')
        ? 'Provável causa: timeout, serviço externo lento ou processo local sem resposta.'
        : normalized.includes('not found') || normalized.includes('enoent')
          ? 'Provável causa: caminho, recurso ou comando não encontrado no workspace.'
          : 'Provável causa: erro da ferramenta, configuração incompleta ou resposta inválida do recurso chamado.';
  return {
    label,
    what: message ? `O que aconteceu: ${message}` : 'O que aconteceu: a chamada terminou sem resultado utilizável.',
    why,
    next: 'Próximo passo: confira o log completo, ajuste a configuração do agente ou da ferramenta e reenvie a última mensagem pelo composer.',
  };
}

function navigateWorkspace(path: string): void {
  if (typeof window === 'undefined') return;
  window.location.assign(path);
}

/** Renders ordered agent parts (text, reasoning, tool calls) without the full bubble chrome. */
export function AgentMsgPartsList({ parts, compact = true }: { parts: AgentMsgPart[]; compact?: boolean }) {
  const markdownComponents = useMemo(() => buildMarkdownComponents(compact), [compact]);
  if (parts.length === 0) return null;
  return <OrderedParts parts={parts} compact={compact} markdownComponents={markdownComponents} isStreaming={false} />;
}
