import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import type { SubagentDialogueEntry, SubagentState, ToolCallState } from '@/client/lilka/types';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import styles from './SubagentActivityView.module.css';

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
        padding={24} align="center" justify="center" className={styles.empty}
      >
        {emptyLabel ?? uiText('subagentDialogue.empty.description')}
      </Inline>
    );
  }
  const toolCalls = subagent.toolCalls ?? [];
  const dialogue = subagent.dialogue ?? [];
  return (
    <div className={styles.scrollArea}>
      <Stack gap={10} className={styles.contentStack} data-testid="subagent-content">
        {subagent.text ? (
          <div className={styles.agentText}>{subagent.text}</div>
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
    <div className={styles.entryBox} data-testid="subagent-tool-call">
      <div className={styles.entryLabel}>
        <Icon name="Tool" size="sm" className={styles.toolIcon} />
        <span>{uiText('subagentDialogue.toolCall', { value0: toolCall.toolName })}</span>
      </div>
      {toolCall.args !== undefined ? <div className={styles.entryValue}>{serialize(toolCall.args)}</div> : null}
      {toolCall.result !== undefined ? <div className={styles.entryValue}>{serialize(toolCall.result)}</div> : null}
    </div>
  );
}

/** Renders an ask_parent round-trip: the question is the "call" and the
 * answer is the "result", styled like a tool-call entry. */
function SubagentDialogueEntryView({ entry }: { entry: SubagentDialogueEntry }) {
  const answered = entry.status === 'answered';
  return (
    <div className={styles.entryBox} data-testid="subagent-dialogue">
      <div className={styles.entryLabel}>
        <Icon name="Info" size="sm" className={styles.toolIcon} />
        <span>{uiText('subagentDialogue.askedParent')}</span>
      </div>
      {entry.question ? <div className={styles.entryValue}>{entry.question}</div> : null}
      {entry.context ? <div className={`${styles.entryValue} ${styles.contextValue}`}>{entry.context}</div> : null}
      <div className={styles.entryLabel} style={{ color: answered ? 'var(--lk-fg-3)' : 'var(--lk-fg-4)' }}>
        <span>{answered ? uiText('subagentDialogue.parentAnswered') : uiText('subagentDialogue.awaitingParent')}</span>
      </div>
      {answered && entry.answer ? <div className={styles.entryValue}>{entry.answer}</div> : null}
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
