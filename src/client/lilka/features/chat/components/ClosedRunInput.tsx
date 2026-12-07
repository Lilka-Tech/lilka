import { useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ClosedExecutionDetails } from './ClosedExecutionDetails';

type InputDefinition = { type?: string; title?: string; enum?: unknown[] };

function parseSubmittedValue(definition: InputDefinition, value: unknown): unknown {
  if (definition.enum) return definition.enum[Number(value)];
  if (definition.type === 'boolean') return value === 'true';
  if (definition.type === 'number' || definition.type === 'integer') return Number(value);
  if (definition.type === 'object' || definition.type === 'array') return JSON.parse(String(value));
  return value;
}

function parseSubmittedValues(fields: string[], properties: Record<string, InputDefinition>, values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(fields.map((field) => [field, parseSubmittedValue(properties[field] ?? {}, values[field])]));
}

function ClosedInputField({
  field,
  requestId,
  definition,
  value,
  onChange,
}: {
  field: string;
  requestId: string;
  definition: InputDefinition;
  value: unknown;
  onChange: (field: string, value: string) => void;
}) {
  const options = definition.enum ?? (definition.type === 'boolean' ? [false, true] : undefined);
  const id = `closed-input-${requestId}-${field}`;
  const label = definition.title ?? field;
  return (
    <label htmlFor={id} style={{ display: 'grid', gap: 6, minWidth: 0 }}>
      <Text as="span" weight={600} tone="secondary" leading={1.4} style={{ fontSize: 12.5 }}>{label}</Text>
      <ClosedInputControl id={id} field={field} definition={definition} options={options} value={value} label={label} onChange={onChange} />
    </label>
  );
}

function ClosedInputControl({
  id,
  field,
  definition,
  options,
  value,
  label,
  onChange,
}: {
  id: string;
  field: string;
  definition: InputDefinition;
  options?: unknown[];
  value: unknown;
  label: string;
  onChange: (field: string, value: string) => void;
}) {
  if (options)
    return (
      <select id={id} className="lk-select" required aria-label={label} value={String(value ?? '')} onChange={(event) => onChange(field, event.target.value)}>
        <option value="">{uiText('operational.selectValue')}</option>
        {options.map((option, index) => (
          <option key={JSON.stringify(option)} value={definition.enum ? index : String(option)}>
            {String(option)}
          </option>
        ))}
      </select>
    );
  const numeric = definition.type === 'integer' || definition.type === 'number';
  return (
    <input
      id={id}
      className="lk-input"
      required
      style={{ minWidth: 0 }}
      type={numeric ? 'number' : 'text'}
      step={definition.type === 'integer' ? 1 : 'any'}
      value={String(value ?? '')}
      onChange={(event) => onChange(field, event.target.value)}
    />
  );
}

/** A suspended closed run resumes in-place; submitted values are validated again by the server. */
export function ClosedRunInput({ conversationId }: { conversationId: string }) {
  const utils = trpc.useUtils();
  const runQuery = trpc.messageRouter.queryLatestConversationGeneration.useQuery({ conversationId }, { refetchInterval: 1000 });
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string>();
  const resume = trpc.messageRouter.resumeClosedExecution.useMutation({
    onSuccess: async () => {
      setValues({});
      setError(undefined);
      await runQuery.refetch();
      await utils.conversationRouter.invalidate();
    },
    onError: (failure) => setError(failure.message),
  });
  const run = runQuery.data;
  const refreshedCompletion = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (run?.runId && run.executorKind === 'closed' && run.status === 'completed' && refreshedCompletion.current !== run.runId) {
      refreshedCompletion.current = run.runId;
      void utils.conversationRouter.invalidate();
    }
  }, [run?.executorKind, run?.status, run?.runId, utils]);
  const details =
    run?.executorKind === 'closed' && ['waiting_input', 'completed', 'error', 'cancelled'].includes(run.status) ? (
      <ClosedExecutionDetails key={run.runId} conversationId={conversationId} runId={run.runId} />
    ) : null;
  if (run?.status !== 'waiting_input' || !run.waitingInput) return details;
  const waiting = run.waitingInput;
  const properties = waiting.schema.properties as Record<string, InputDefinition>;
  const updateValue = (field: string, value: string) => setValues((current) => ({ ...current, [field]: value }));
  const submit = () => {
    try {
      resume.mutate({
        runId: run.runId,
        expectedVersion: waiting.version,
        values: parseSubmittedValues(waiting.fields, properties, values),
      });
    } catch {
      setError('Enter valid JSON for the structured field.');
    }
  };
  return (
    <>
      {details}
      <form
        aria-label={uiText('operational.operationalInput')}
        style={{
          minWidth: 0,
          margin: '10px 16px 16px',
          borderRadius: 'var(--lk-r-lg)',
          border: '1px solid var(--lk-border-strong)',
          background: 'var(--lk-panel)',
          boxShadow: 'var(--lk-sh-2)',
          overflow: 'hidden',
        }}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--lk-divider)', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <Text as="span" size={10} weight={700} tone="muted" style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>
            {uiText('operational.operationalInput')}
          </Text>
          <Text as="strong" size={13} weight={600} tone="default" leading={1.4}>{uiText('operational.inputToContinue')}</Text>
        </div>
        <div style={{ padding: 16, display: 'grid', gap: 14, minWidth: 0 }}>
          {waiting.fields.map((field) => (
            <ClosedInputField
              key={`${waiting.requestId}:${field}`}
              field={field}
              requestId={waiting.requestId}
              definition={properties[field] ?? {}}
              value={values[field]}
              onChange={updateValue}
            />
          ))}
          {error ? (
            <Text role="alert" as="p" size={12} tone="err" leading={1.45} style={{ margin: 0 }}>
              {error}
            </Text>
          ) : null}
          <Inline justify="end" align="stretch">
            <Button type="submit" variant="primary" size="sm" disabled={resume.isPending}>
              {uiText('operational.resumeOperation')}
            </Button>
          </Inline>
        </div>
      </form>
    </>
  );
}
