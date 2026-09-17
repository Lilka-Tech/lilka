import { type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, useEffect, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EDITOR_TAB_WIDTH } from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabMetrics';
import { t as uiText } from '@/client/lilka/i18n';
import type { SubagentDialogueEntry, SubagentState, ToolCallState } from '@/client/lilka/types';

const panelStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const tabsBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'stretch',
  background: 'var(--lk-bg-2)',
  borderBottom: '1px solid var(--lk-border)',
  minHeight: 35,
  minWidth: 0,
};

const tabsBarScrollStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  alignItems: 'stretch',
  overflowX: 'auto',
  overflowY: 'hidden',
  scrollbarWidth: 'none',
};

const composerDisabledStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  height: 40,
  padding: '0 12px',
  margin: '10px 12px',
  borderRadius: 10,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-4)',
  fontSize: 13,
  cursor: 'not-allowed',
  userSelect: 'none',
};

export interface SubagentDialoguePanelProps {
  /** Live subagent state for the active generation, keyed by subagentId. */
  subagents: Map<string, SubagentState>;
  visible: boolean;
}

/**
 * SubagentDialoguePanel — an auxiliary side-panel that mirrors the tab chrome of
 * SideChatsPanel but is fed by the live `subagentsMap` of the active generation
 * instead of real child conversations.
 *
 * Key differences from SideChatsPanel:
 * - One tab per subagent (keyed by subagentId; title = subagent role).
 * - Tabs are NOT closable — they only appear/disappear as the parent generation
 *   mutates the map (driven by props, not user action).
 * - The composer row is rendered visibly disabled: a subagent is an ephemeral
 *   stream, not a chat the user types into.
 * - Tab content renders the subagent's live text, its tool calls, and its
 *   ask_parent question/answer round-trips as tool-call-style entries.
 */
export function SubagentDialoguePanel({ subagents, visible }: SubagentDialoguePanelProps) {
  const entries = [...subagents.values()];
  const [activeTabId, setActiveTabId] = useState<string | null>(null);

  // Keep an active tab selected as the map changes: default to the first
  // subagent, and re-home selection if the active one disappears.
  useEffect(() => {
    const ids = [...subagents.keys()];
    if (ids.length === 0) {
      if (activeTabId !== null) setActiveTabId(null);
      return;
    }
    if (!activeTabId || !subagents.has(activeTabId)) {
      setActiveTabId(ids[0] ?? null);
    }
  }, [activeTabId, subagents]);

  const hasTabs = entries.length > 0;
  const activeSubagent = activeTabId ? subagents.get(activeTabId) : undefined;

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>, tabId: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setActiveTabId(tabId);
    }
  };

  return (
    <div style={{ ...panelStyle, display: visible ? 'flex' : 'none' }} data-work-surface="subagents" aria-hidden={!visible}>
      <div style={tabsBarStyle} role="tablist" aria-label={uiText('subagentDialogue.title')}>
        <div style={tabsBarScrollStyle}>
          {entries.map((subagent) => {
            const selected = subagent.id === activeTabId;
            const title = subagent.role?.trim() || uiText('subagentDialogue.tab.fallback');
            return (
              <div
                key={subagent.id}
                role="tab"
                aria-selected={selected}
                tabIndex={visible ? 0 : -1}
                title={title}
                onClick={() => setActiveTabId(subagent.id)}
                onKeyDown={(event) => handleTabKeyDown(event, subagent.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '0 10px',
                  width: EDITOR_TAB_WIDTH,
                  minWidth: EDITOR_TAB_WIDTH,
                  maxWidth: EDITOR_TAB_WIDTH,
                  height: 35,
                  marginBottom: -1,
                  boxSizing: 'border-box',
                  flexShrink: 0,
                  background: selected ? 'var(--lk-bg)' : 'transparent',
                  borderRight: '1px solid var(--lk-border)',
                  borderTop: `2px solid ${selected ? 'var(--lk-accent)' : 'transparent'}`,
                  borderBottom: `1px solid ${selected ? 'var(--lk-bg)' : 'transparent'}`,
                  color: selected ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                  fontSize: 11.5,
                  fontWeight: selected ? 600 : 400,
                  cursor: 'pointer',
                  userSelect: 'none',
                  outline: 'none',
                  overflow: 'hidden',
                }}
              >
                <Icon name="Agents" size="sm" style={{ width: 12, height: 12, flexShrink: 0, color: selected ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
                <SubagentStatusDot status={subagent.status} />
              </div>
            );
          })}
        </div>
      </div>

      {!hasTabs ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            padding: 24,
            textAlign: 'center',
          }}
        >
          <div style={{ fontWeight: 600, fontSize: 13 }}>{uiText('subagentDialogue.empty.title')}</div>
          <div style={{ color: 'var(--lk-text-muted)', fontSize: 12, maxWidth: 360 }}>{uiText('subagentDialogue.empty.description')}</div>
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px 12px 4px' }}>
            {activeSubagent ? <SubagentTabContent subagent={activeSubagent} /> : null}
          </div>
          <div aria-disabled style={composerDisabledStyle} title={uiText('subagentDialogue.composer.disabled')}>
            {uiText('subagentDialogue.composer.disabled')}
          </div>
        </div>
      )}
    </div>
  );
}

function SubagentStatusDot({ status }: { status: SubagentState['status'] }) {
  const color = status === 'error' ? 'var(--lk-danger, #e5484d)' : status === 'done' ? 'var(--lk-success, #30a46c)' : 'var(--lk-accent)';
  return <span aria-hidden style={{ width: 7, height: 7, borderRadius: '50%', background: color, flexShrink: 0 }} />;
}

/** Renders a single subagent's live stream: its text, tool calls, and the
 * ask_parent question/answer round-trips as tool-call-style entries. */
function SubagentTabContent({ subagent }: { subagent: SubagentState }) {
  const toolCalls = subagent.toolCalls ?? [];
  const dialogue = subagent.dialogue ?? [];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }} data-testid="subagent-content">
      {subagent.text ? (
        <div style={{ fontSize: 13, lineHeight: 1.55, color: 'var(--lk-fg-2)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{subagent.text}</div>
      ) : null}
      {toolCalls.map((toolCall, index) => (
        <SubagentToolCallEntry key={toolCall.id ?? `${toolCall.toolName}:${index}`} toolCall={toolCall} />
      ))}
      {dialogue.map((entry) => (
        <SubagentDialogueEntryView key={entry.questionId} entry={entry} />
      ))}
    </div>
  );
}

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
