import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { type AdvisorPolicy, AdvisorPolicySchema, resolveAdvisorPolicy } from '@/server/shared/types/advisor-policy';

const copy = (key: string) => uiText(`agents.advisor.${key}`);

export function AdvisorPolicyEditor({
  name,
  policy,
  disabled,
  onSave,
  onRemove,
}: {
  name: string;
  policy?: AdvisorPolicy | null;
  disabled?: boolean;
  onSave: (policy: AdvisorPolicy) => void;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState(() => resolveAdvisorPolicy(policy));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(resolveAdvisorPolicy(policy));
  }, [policy]);
  const textField = (key: 'purpose' | 'inputDescription' | 'expectedOutput') => (
    <label style={{ display: 'grid', gap: 4 }}>
      {copy(key)}
      <textarea
        aria-label={`${name}: ${copy(key)}`}
        rows={2}
        value={draft[key]}
        maxLength={2000}
        style={{ ...inputStyle, height: 'auto' }}
        onInput={(event) => setDraft({ ...draft, [key]: event.currentTarget.value })}
      />
    </label>
  );
  return (
    <details style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 12 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
        {name} · {copy(draft.control)}
      </summary>
      <fieldset disabled={disabled} style={{ display: 'grid', gap: 12, padding: '12px 0 0', border: 0, minWidth: 0, fontSize: 12 }}>
        {textField('purpose')}
        {textField('inputDescription')}
        {textField('expectedOutput')}
        <label>
          {copy('control')}
          <select
            aria-label={`${name}: ${copy('control')}`}
            value={draft.control}
            style={inputStyle}
            onChange={(event) => setDraft({ ...draft, control: event.target.value as AdvisorPolicy['control'] })}
          >
            <option value="consult">{copy('consult')}</option>
            <option value="transfer">{copy('transfer')}</option>
          </select>
        </label>
        <p style={{ margin: 0, color: 'var(--lk-fg-3)' }}>{copy('controlHelp')}</p>
        <label>
          {copy('maxChars')}
          <input
            aria-label={`${name}: ${copy('maxChars')}`}
            type="number"
            min={0}
            max={100000}
            value={draft.context.maxChars}
            style={inputStyle}
            onInput={(event) => setDraft({ ...draft, context: { ...draft.context, maxChars: Number(event.currentTarget.value) } })}
          />
        </label>
        {(['includeMemory', 'includeKnowledge', 'includeGuides'] as const).map((key) => (
          <Toggle
            key={key}
            label={copy(key)}
            ariaLabel={`${name}: ${copy(key)}`}
            on={draft.context[key]}
            onChange={(value) => setDraft({ ...draft, context: { ...draft.context, [key]: value } })}
          />
        ))}
        <label>
          {copy('tools')}
          <textarea
            aria-label={`${name}: ${copy('tools')}`}
            rows={2}
            style={{ ...inputStyle, height: 'auto' }}
            value={draft.permissions.toolNames.join('\n')}
            onInput={(event) =>
              setDraft({
                ...draft,
                permissions: {
                  toolNames: event.currentTarget.value
                    .split('\n')
                    .map((name) => name.trim())
                    .filter(Boolean),
                },
              })
            }
          />
        </label>
        <p style={{ margin: 0, color: 'var(--lk-fg-3)' }}>{copy('toolsHelp')}</p>
        {(['maxCalls', 'maxDepth', 'timeoutMs', 'maxOutputTokens'] as const).map((key) => (
          <label key={key}>
            {copy(key)}
            <input
              aria-label={`${name}: ${copy(key)}`}
              type="number"
              style={inputStyle}
              value={draft.limits[key]}
              onInput={(event) => setDraft({ ...draft, limits: { ...draft.limits, [key]: Number(event.currentTarget.value) } })}
            />
          </label>
        ))}
        {error ? <InlineStatus tone="error">{error}</InlineStatus> : null}
        <div style={{ display: 'flex', gap: 8 }}>
          <Button
            size="sm"
            onClick={() => {
              const result = AdvisorPolicySchema.safeParse(draft);
              if (!result.success) {
                setError(result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));
                return;
              }
              setError(null);
              onSave(result.data);
            }}
          >
            {copy('save')}
          </Button>
          <Button size="sm" onClick={onRemove}>
            {copy('remove')}
          </Button>
        </div>
      </fieldset>
    </details>
  );
}
