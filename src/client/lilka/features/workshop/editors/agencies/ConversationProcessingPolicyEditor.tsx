import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { type ConversationProcessingPolicy, ConversationProcessingPolicySchema } from '@/server/shared/types/conversation-processing';
import styles from './ConversationProcessingPolicyEditor.module.css';

const copy = (key: string) => uiText(`processing.${key}`);
const textArea = { ...inputStyle, height: 'auto' };
type Resource = { id: string; name: string };

export function ConversationProcessingPolicyEditor({
  policy,
  agents,
  labs,
  onSave,
  busy,
}: {
  policy: ConversationProcessingPolicy;
  agents: Resource[];
  labs: Resource[];
  onSave: (policy: ConversationProcessingPolicy) => void;
  busy?: boolean;
}) {
  const [draft, setDraft] = useState(policy);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(policy);
  }, [policy]);
  const nextId = (prefix: string) => `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  const picker = (label: string, value: string | null, resources: Resource[], change: (id: string | null) => void) => (
    <label className={styles.grid}>
      {label}
      <select aria-label={label} style={inputStyle} value={value ?? ''} onChange={(event) => change(event.target.value || null)}>
        <option value="">{copy('unconfigured')}</option>
        {value && !resources.some((resource) => resource.id === value) ? (
          <option value={value}>
            {copy('missing')}: {value}
          </option>
        ) : null}
        {resources.map((resource) => (
          <option key={resource.id} value={resource.id}>
            {resource.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <fieldset disabled={busy} className={styles.fieldset}>
      <p className={styles.marginless}>{copy('policyHelp')}</p>
      {draft.seed ? (
        <Text as="p" tone="muted" className={styles.marginless}>
          Seed: {draft.seed.id} · v{draft.seed.version}
        </Text>
      ) : null}
      <Toggle label={copy('enabled')} on={draft.enabled} onChange={(enabled) => setDraft({ ...draft, enabled })} />
      <Text as="p" tone="muted" className={styles.marginless}>
        {copy('triggerHelp')}
      </Text>
      {picker(copy('decisionAgent'), draft.decisionAgentId, agents, (decisionAgentId) => setDraft({ ...draft, decisionAgentId }))}
      {picker(copy('draftingAgent'), draft.draftingAgentId, agents, (draftingAgentId) => setDraft({ ...draft, draftingAgentId }))}
      {!draft.decisionAgentId ? <InlineStatus tone="warning">{copy('missingDecision')}</InlineStatus> : null}
      {!draft.draftingAgentId ? <InlineStatus>{copy('missingDrafting')}</InlineStatus> : null}
      <label className={styles.grid}>
        {copy('instructions')}
        <textarea
          aria-label={copy('instructions')}
          value={draft.instructions}
          rows={6}
          style={textArea}
          onInput={(event) => setDraft({ ...draft, instructions: event.currentTarget.value })}
        />
      </label>
      <details>
        <summary>{copy('subjects')}</summary>
        <div className={styles.gridSpaced}>
          <p>{copy('subjectsHelp')}</p>
          {draft.subjects.map((subject, index) => (
            <fieldset key={subject.id} className={styles.grid}>
              <legend>{subject.id}</legend>
              <label>
                {copy('label')}
                <input
                  aria-label={`${subject.id}: ${copy('label')}`}
                  style={inputStyle}
                  value={subject.label}
                  onInput={(event) =>
                    setDraft({ ...draft, subjects: draft.subjects.map((item, i) => (i === index ? { ...item, label: event.currentTarget.value } : item)) })
                  }
                />
              </label>
              <label>
                {copy('scope')}
                <textarea
                  aria-label={`${subject.id}: ${copy('scope')}`}
                  style={textArea}
                  rows={2}
                  value={subject.description}
                  onInput={(event) =>
                    setDraft({
                      ...draft,
                      subjects: draft.subjects.map((item, i) => (i === index ? { ...item, description: event.currentTarget.value } : item)),
                    })
                  }
                />
              </label>
              <Button size="sm" onClick={() => setDraft({ ...draft, subjects: draft.subjects.filter((_, i) => i !== index) })}>
                {copy('remove')}
              </Button>
            </fieldset>
          ))}
          <Button
            size="sm"
            onClick={() => setDraft({ ...draft, subjects: [...draft.subjects, { id: nextId('subject'), label: copy('newSubject'), description: '' }] })}
          >
            {copy('addSubject')}
          </Button>
        </div>
      </details>
      <details>
        <summary>{copy('evaluations')}</summary>
        <div className={styles.gridSpaced}>
          <p>{copy('evaluationsHelp')}</p>
          {draft.evaluations.map((evaluation, index) => (
            <fieldset key={evaluation.id} className={styles.grid}>
              <legend>
                {evaluation.label} · {evaluation.id}
              </legend>
              <label>
                {copy('label')}
                <input
                  aria-label={`${evaluation.id}: ${copy('label')}`}
                  style={inputStyle}
                  value={evaluation.label}
                  onInput={(event) =>
                    setDraft({
                      ...draft,
                      evaluations: draft.evaluations.map((item, i) => (i === index ? { ...item, label: event.currentTarget.value } : item)),
                    })
                  }
                />
              </label>
              <label>
                {copy('criterion')}
                <textarea
                  aria-label={`${evaluation.id}: ${copy('criterion')}`}
                  style={textArea}
                  rows={3}
                  value={evaluation.instruction}
                  onInput={(event) =>
                    setDraft({
                      ...draft,
                      evaluations: draft.evaluations.map((item, i) => (i === index ? { ...item, instruction: event.currentTarget.value } : item)),
                    })
                  }
                />
              </label>
              <label>
                {copy('threshold')}
                <input
                  aria-label={`${evaluation.id}: ${copy('threshold')}`}
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  style={inputStyle}
                  value={evaluation.minProbability ?? ''}
                  onInput={(event) =>
                    setDraft({
                      ...draft,
                      evaluations: draft.evaluations.map((item, i) =>
                        i === index ? { ...item, minProbability: event.currentTarget.value === '' ? null : Number(event.currentTarget.value) } : item,
                      ),
                    })
                  }
                />
              </label>
              <Button
                size="sm"
                disabled={draft.evaluations.length === 1}
                onClick={() =>
                  setDraft({
                    ...draft,
                    evaluations: draft.evaluations.filter((_, i) => i !== index),
                    routes: draft.routes.map((route) => ({
                      ...route,
                      enabled: route.requireAll.includes(evaluation.id) || route.requireAny.includes(evaluation.id) ? false : route.enabled,
                      requireAll: route.requireAll.filter((id) => id !== evaluation.id),
                      requireAny: route.requireAny.filter((id) => id !== evaluation.id),
                    })),
                  })
                }
              >
                {copy('remove')}
              </Button>
            </fieldset>
          ))}
          <Button
            size="sm"
            onClick={() =>
              setDraft({
                ...draft,
                evaluations: [
                  ...draft.evaluations,
                  { id: nextId('evaluation'), label: copy('newEvaluation'), instruction: copy('newCriterion'), minProbability: null },
                ],
              })
            }
          >
            {copy('addEvaluation')}
          </Button>
        </div>
      </details>
      <section className={styles.grid}>
        <strong>{copy('routes')}</strong>
        <p>{copy('routesHelp')}</p>
        {draft.routes.map((route, index) => {
          const update = (patch: Partial<typeof route>) =>
            setDraft({ ...draft, routes: draft.routes.map((item, i) => (i === index ? { ...item, ...patch } : item)) });
          return (
            <details key={route.id} className={styles.routeCard}>
              <summary>
                {route.label} · {copy(route.policy)}
                {!route.enabled ? ` · ${copy('disabled')}` : ''}
              </summary>
              <div className={styles.gridSpaced}>
                <Toggle
                  label={copy('routeEnabled')}
                  ariaLabel={`${route.id}: ${copy('routeEnabled')}`}
                  on={route.enabled}
                  onChange={(enabled) => update({ enabled })}
                />
                <label>
                  {copy('label')}
                  <input
                    aria-label={`${route.id}: ${copy('label')}`}
                    style={inputStyle}
                    value={route.label}
                    onInput={(event) => update({ label: event.currentTarget.value })}
                  />
                </label>
                <label>
                  {copy('destination')}
                  <select
                    aria-label={`${route.id}: ${copy('destination')}`}
                    style={inputStyle}
                    value={route.destination}
                    onChange={(event) => update({ destination: event.target.value as typeof route.destination, targetId: null })}
                  >
                    {(['catalog', 'memory', 'knowledge', 'instruction'] as const).map((destination) => (
                      <option key={destination} value={destination}>
                        {copy(destination)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {copy('policy')}
                  <select
                    aria-label={`${route.id}: ${copy('policy')}`}
                    style={inputStyle}
                    value={route.policy}
                    onChange={(event) => update({ policy: event.target.value as typeof route.policy })}
                  >
                    <option value="review">{copy('review')}</option>
                    <option value="automatic">{copy('automatic')}</option>
                  </select>
                </label>
                {route.destination === 'instruction'
                  ? picker(`${route.id}: ${copy('targetAgent')}`, route.targetId, agents, (targetId) => update({ targetId }))
                  : null}
                {route.destination === 'knowledge' ? picker(`${route.id}: Knowledge Lab`, route.targetId, labs, (targetId) => update({ targetId })) : null}
                {route.destination === 'memory' ? <p>{copy('memoryScope')}</p> : null}
                <Toggle
                  label={copy('deduplicate')}
                  ariaLabel={`${route.id}: ${copy('deduplicate')}`}
                  on={route.deduplicate}
                  onChange={(deduplicate) => update({ deduplicate })}
                />
                <label>
                  {copy('expectedResult')}
                  <textarea
                    aria-label={`${route.id}: ${copy('expectedResult')}`}
                    rows={4}
                    style={textArea}
                    value={route.expectedResult}
                    onInput={(event) => update({ expectedResult: event.currentTarget.value })}
                  />
                </label>
                <label>
                  {copy('novelty')}
                  <textarea
                    aria-label={`${route.id}: ${copy('novelty')}`}
                    rows={3}
                    style={textArea}
                    value={route.noveltyInstruction}
                    onInput={(event) => update({ noveltyInstruction: event.currentTarget.value })}
                  />
                </label>
                <fieldset className={styles.grid}>
                  <legend>{copy('routeSubjects')}</legend>
                  <p>{copy('routeSubjectsHelp')}</p>
                  {draft.subjects.map((subject) => (
                    <Toggle
                      key={subject.id}
                      label={subject.label}
                      ariaLabel={`${route.id}: subject: ${subject.id}`}
                      on={route.subjectIds.includes(subject.id)}
                      onChange={(selected) =>
                        update({ subjectIds: selected ? [...route.subjectIds, subject.id] : route.subjectIds.filter((id) => id !== subject.id) })
                      }
                    />
                  ))}
                </fieldset>
                {(['requireAll', 'requireAny'] as const).map((kind) => (
                  <fieldset key={kind} className={styles.grid}>
                    <legend>{copy(kind)}</legend>
                    {draft.evaluations.map((evaluation) => (
                      <Toggle
                        key={evaluation.id}
                        label={evaluation.label}
                        ariaLabel={`${route.id}: ${kind}: ${evaluation.id}`}
                        on={route[kind].includes(evaluation.id)}
                        onChange={(selected) =>
                          update({ [kind]: selected ? [...route[kind], evaluation.id] : route[kind].filter((id) => id !== evaluation.id) })
                        }
                      />
                    ))}
                  </fieldset>
                ))}
                <Button size="sm" onClick={() => setDraft({ ...draft, routes: draft.routes.filter((_, i) => i !== index) })}>
                  {copy('remove')}
                </Button>
              </div>
            </details>
          );
        })}
        <Button
          size="sm"
          onClick={() =>
            setDraft({
              ...draft,
              routes: [
                ...draft.routes,
                ConversationProcessingPolicySchema.shape.routes.element.parse({
                  id: nextId('route'),
                  label: copy('newRoute'),
                  subjectIds: [],
                  deduplicate: true,
                  noveltyInstruction: draft.routes[0]?.noveltyInstruction ?? copy('newCriterion'),
                  destination: 'catalog',
                  enabled: false,
                  requireAll: [],
                  requireAny: [],
                  policy: 'review',
                  targetId: null,
                }),
              ],
            })
          }
        >
          {copy('addRoute')}
        </Button>
      </section>
      <details>
        <summary>{copy('limits')}</summary>
        <div className={styles.gridSpaced}>
          {(['maxMessages', 'maxEvents', 'maxContextChars', 'timeoutMs'] as const).map((key) => (
            <label key={key}>
              {copy(key)}
              <input
                aria-label={copy(key)}
                style={inputStyle}
                type="number"
                value={draft.limits[key]}
                onInput={(event) => setDraft({ ...draft, limits: { ...draft.limits, [key]: Number(event.currentTarget.value) } })}
              />
            </label>
          ))}
        </div>
      </details>
      {error ? <InlineStatus tone="error">{error}</InlineStatus> : null}
      <Button
        variant="primary"
        onClick={() => {
          const result = ConversationProcessingPolicySchema.safeParse(draft);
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
    </fieldset>
  );
}
