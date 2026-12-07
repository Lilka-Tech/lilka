import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { t as uiText } from '@/client/lilka/i18n';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { type AgentIoProfile, AgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';
import '@/client/lilka/features/hooks/scoped-hooks.css';
import { Grid } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

export const AGENT_IO_PROFILE_DOCS_HREF = 'https://github.com/Lilka-Tech/lilka/blob/main/docs/sdd/adr-specialized-agents-v2-m1.md';

const textareaStyle: CSSProperties = {
  ...inputStyle,
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  fontSize: 12,
  lineHeight: 1.45,
  minHeight: 140,
  resize: 'vertical',
  width: '100%',
  boxSizing: 'border-box',
};

function formatIoProfile(profile: AgentIoProfile | null | undefined): string {
  if (profile === null || profile === undefined) return '';
  return JSON.stringify(profile, null, 2);
}

function parseIoProfileText(text: string): { ok: true; value: AgentIoProfile | null } | { ok: false; message: string } {
  const trimmed = text.trim();
  if (!trimmed) return { ok: true, value: null };
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const result = AgentIoProfileSchema.safeParse(parsed);
    if (!result.success) {
      const details = result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ');
      return { ok: false, message: uiText('agents.ioProfile.invalidSchema', { details }) };
    }
    return { ok: true, value: result.data };
  } catch {
    return { ok: false, message: uiText('agents.ioProfile.invalidJson') };
  }
}

function profilesEqual(a: AgentIoProfile | null | undefined, b: AgentIoProfile | null | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function AgentOutputContractHint({ contract }: { contract: { id: string; version: number } }) {
  return (
    <section className="lk-hook-editor__io-hints" aria-label={uiText('agents.ioProfile.contractPreview')} data-output-contract={contract.id}>
      <p className="lk-hook-editor__help">{uiText('hooks.editor.ioProfile.outputContract', { id: contract.id, version: contract.version })}</p>
    </section>
  );
}

export interface AgentIoProfileSectionProps {
  agent: AgentResponse;
  readOnly?: boolean;
  onChange: (ioProfile: AgentIoProfile | null) => void;
}

/** Optional specialized-agent I/O profile editor (JSON + read-only output contract hint). */
export function AgentIoProfileSection({ agent, readOnly = false, onChange }: AgentIoProfileSectionProps) {
  const [text, setText] = useState(() => formatIoProfile(agent.ioProfile));
  const [parseError, setParseError] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when switching agents; keying on ioProfile would discard in-progress edits on every refetch
  useEffect(() => {
    setText(formatIoProfile(agent.ioProfile));
    setParseError(null);
  }, [agent.id]);

  const previewContract = useMemo(() => {
    const parsed = parseIoProfileText(text);
    if (parsed.ok && parsed.value?.outputContract) return parsed.value.outputContract;
    return agent.ioProfile?.outputContract ?? null;
  }, [agent.ioProfile?.outputContract, text]);

  const commitText = (nextText: string) => {
    setText(nextText);
    const parsed = parseIoProfileText(nextText);
    if (!parsed.ok) {
      setParseError(parsed.message);
      return;
    }
    setParseError(null);
    if (!profilesEqual(parsed.value, agent.ioProfile)) onChange(parsed.value);
  };

  return (
    <CollapsibleCard defaultExpanded={Boolean(agent.ioProfile)} title={uiText('agents.ioProfile.sectionTitle')} subtitle={uiText('agents.ioProfile.subtitle')}>
      <Text as="p" size={12} tone="secondary" leading={1.45} style={{ margin: 0 }}>
        {uiText('agents.ioProfile.intro')}{' '}
        <a href={AGENT_IO_PROFILE_DOCS_HREF} target="_blank" rel="noopener noreferrer">
          {uiText('agents.ioProfile.docsLink')}
        </a>
      </Text>

      {previewContract ? <AgentOutputContractHint contract={previewContract} /> : null}

      {!agent.ioProfile && !text.trim() ? <p className="lk-hook-editor__help">{uiText('agents.ioProfile.empty')}</p> : null}

      <Grid as="label" gap={6}>
        <Text as="span" size={11} weight={600} tone="muted" style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>
          {uiText('agents.ioProfile.jsonLabel')}
        </Text>
        <textarea
          aria-label={uiText('agents.ioProfile.jsonLabel')}
          readOnly={readOnly}
          style={textareaStyle}
          placeholder={uiText('agents.ioProfile.jsonPlaceholder')}
          value={text}
          onInput={(event) => commitText(event.currentTarget.value)}
        />
      </Grid>

      {parseError ? (
        <p role="alert" className="lk-hook-editor__effect-warning" data-io-profile-error="true">
          {parseError}
        </p>
      ) : null}
    </CollapsibleCard>
  );
}
