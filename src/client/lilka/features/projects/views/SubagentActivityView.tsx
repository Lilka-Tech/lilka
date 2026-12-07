import { type CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import type { SubagentDialogueEntry, SubagentState, ToolCallState } from '@/client/lilka/types';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';

const entryBoxStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  padding: 10,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

const entryLabelStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  fontSize: 11.5,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
};

const entryValueStyle: CSSProperties = {
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 12,
  lineHeight: 1.5,
  color: 'var(--lk-fg-2)',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
};

export interface SubagentActivityViewProps {
  /** Live subagent stream state for the active generation, or undefined when idle. */
  subagent?: SubagentState;
  /** Shown when there is no live activity for this subagent. */
  emptyLabel?: string;
}

/**
 * SubagentActivityView — renders a single subagent's live stream: the text sent
 * to the model, its tool calls, and the ask_parent question/answer round-trips.
 * Used by the per-subagent "show activity" view in the subagents list.
 */
export function SubagentActivityView({ subagent, emptyLabel }: SubagentActivityViewProps) {
  if (!subagent) {
    return (
      <Inline
        role="status"
        padding={24} align="center" justify="center" style={{ flex: 1, color: 'var(--lk-text-muted)', fontSize: 12 }}
      >
        {emptyLabel ?? uiText('subagentDialogue.empty.description')}
      </Inline>
    );
  }
  const toolCalls = subagent.toolCalls ?? [];
  const dialogue = subagent.dialogue ?? [];
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px 12px 4px' }}>
      <Stack gap={10} style={{ minWidth: 0 }} data-testid="subagent-content">
        {subagent.text ? (
          <div style={{ fontSize: 13, lineHeight: 1.55, color: 'var(--lk-fg-2)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{subagent.text}</div>
        ) : null}
        {toolCalls.map((toolCall, index) => (
          <SubagentToolCallEntry key={toolCall.id ?? `${toolCall.toolName}:${index}`} toolCall={toolCall} />
        ))}
        {dialogue.map((entry) => (
          <SubagentDialogueEntryView key={entry.questionId} entry={entry} />
        ))}
      </Stack>
    </div>
  );
}

function SubagentToolCallEntry({ toolCall }: { toolCall: ToolCallState }) {
  return (
    <div style={entryBoxStyle} data-testid="subagent-tool-call">
      <div style={entryLabelStyle}>
        <Icon name="Tool" size="sm" style={{ width: 12, height: 12, flexShrink: 0 }} />
        <span>{uiText('subagentDialogue.toolCall', { value0: toolCall.toolName })}</span>
      </div>
      {toolCall.args !== undefined ? <div style={entryValueStyle}>{serialize(toolCall.args)}</div> : null}
      {toolCall.result !== undefined ? <div style={entryValueStyle}>{serialize(toolCall.result)}</div> : null}
    </div>
  );
}

/** Renders an ask_parent round-trip: the question is the "call" and the
 * answer is the "result", styled like a tool-call entry. */
function SubagentDialogueEntryView({ entry }: { entry: SubagentDialogueEntry }) {
  const answered = entry.status === 'answered';
  return (
    <div style={entryBoxStyle} data-testid="subagent-dialogue">
      <div style={entryLabelStyle}>
        <Icon name="Info" size="sm" style={{ width: 12, height: 12, flexShrink: 0 }} />
        <span>{uiText('subagentDialogue.askedParent')}</span>
      </div>
      {entry.question ? <div style={entryValueStyle}>{entry.question}</div> : null}
      {entry.context ? <div style={{ ...entryValueStyle, color: 'var(--lk-fg-4)' }}>{entry.context}</div> : null}
      <div style={{ ...entryLabelStyle, color: answered ? 'var(--lk-fg-3)' : 'var(--lk-fg-4)' }}>
        <span>{answered ? uiText('subagentDialogue.parentAnswered') : uiText('subagentDialogue.awaitingParent')}</span>
      </div>
      {answered && entry.answer ? <div style={entryValueStyle}>{entry.answer}</div> : null}
    </div>
  );
}

function serialize(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
