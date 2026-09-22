import { useEffect, useRef, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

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
    <label htmlFor={id} style={{ display: 'grid', gap: 4 }}>
      {label}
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
      <select id={id} required aria-label={label} value={String(value ?? '')} onChange={(event) => onChange(field, event.target.value)}>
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
  if (run?.status !== 'waiting_input' || !run.waitingInput) return null;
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
    <form
      aria-label={uiText('operational.operationalInput')}
      style={{ minWidth: 0, padding: 16, display: 'grid', gap: 8 }}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <strong>{uiText('operational.inputToContinue')}</strong>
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
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" disabled={resume.isPending}>
        {uiText('operational.resumeOperation')}
      </button>
    </form>
  );
}
