import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { DecisionGraphEditor } from '@/client/lilka/features/workshop/editors/agents/DecisionGraphEditor';
import '@/client/lilka/features/workshop/editors/agents/decision-graph.css';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { type DecisionGraphV1, DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';

// The engine editor renders directly inside the workshop pane, which is
// `overflow: hidden`. Unlike the other resource editors it does not go through
// `ResourceEditorShell` (whose content area already scrolls), so it needs its own
// flex-filling scroll container — otherwise tall content (e.g. the expanded graph
// editor) overflows the viewport with no way to scroll down.
const engineScrollAreaStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflowY: 'auto',
  background: 'var(--lk-bg-2)',
};

type DefaultResponse = DecisionGraphV1['defaultResponses'][number];

const engineEditorCss = `
.lk-engine-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.lk-engine-title__input {
  flex: 1;
  min-width: 0;
  padding: 4px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--lk-fg);
  font: 700 clamp(18px, 2.4vw, 24px) var(--lk-ff);
  outline: none;
}
.lk-engine-title__input:hover:not(:disabled) {
  border-color: var(--lk-border);
}
.lk-engine-title__input:focus-visible {
  border-color: var(--lk-accent);
  background: var(--lk-bg-2);
  box-shadow: 0 0 0 2px var(--lk-accent-ring, color-mix(in oklab, var(--lk-accent) 22%, transparent));
}
.lk-engine-title__edit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  flex: none;
  border: 1px solid var(--lk-border);
  border-radius: 8px;
  background: var(--lk-bg-2);
  color: var(--lk-fg-2);
  cursor: pointer;
}
.lk-engine-title__edit:hover {
  border-color: var(--lk-accent);
  color: var(--lk-accent);
}
.lk-engine-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 300;
  display: grid;
  place-items: center;
  padding: 16px;
  overflow: auto;
  background: oklch(0.12 0.01 300 / 0.62);
}
.lk-engine-modal {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  width: min(520px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  overflow: hidden;
  border: 1px solid var(--lk-border);
  border-radius: var(--lk-r-lg, 14px);
  background: var(--lk-panel);
  color: var(--lk-fg);
  box-shadow: var(--lk-sh-pop, 0 20px 60px rgb(0 0 0 / 0.35));
}
.lk-engine-modal__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--lk-divider, var(--lk-border));
}
.lk-engine-modal__head h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}
.lk-engine-modal__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  flex: none;
  border: 1px solid var(--lk-border);
  border-radius: 8px;
  background: var(--lk-bg-2);
  color: var(--lk-fg-2);
  cursor: pointer;
}
.lk-engine-modal__close:hover {
  border-color: var(--lk-accent);
  color: var(--lk-accent);
}
.lk-engine-modal__body {
  padding: 16px;
  overflow: auto;
  display: grid;
  gap: 10px;
}
.lk-engine-modal__foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--lk-divider, var(--lk-border));
  background: var(--lk-bg-2);
}
.lk-default-responses {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 10px;
}
.lk-default-response {
  display: grid;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--lk-border);
  border-radius: 10px;
  background: var(--lk-panel);
}
.lk-default-response__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.lk-default-response__badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--lk-accent);
}
.lk-default-response__remove {
  padding: 4px 10px;
  border: 1px solid var(--lk-border);
  border-radius: 6px;
  background: transparent;
  color: var(--lk-err, #ef4444);
  font: 600 12px var(--lk-ff);
  cursor: pointer;
}
.lk-default-response__remove:hover {
  border-color: var(--lk-err, #ef4444);
}
.lk-default-field {
  display: grid;
  gap: 4px;
}
.lk-default-field > span {
  font-size: 11px;
  font-weight: 600;
  color: var(--lk-fg-2);
}
.lk-default-field input,
.lk-default-field textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 36px;
  padding: 8px 10px;
  border: 1px solid var(--lk-border);
  border-radius: 8px;
  background: var(--lk-bg-2);
  color: var(--lk-fg);
  font: inherit;
  font-size: 12.5px;
}
.lk-default-field textarea {
  min-height: 66px;
  resize: vertical;
  line-height: 1.5;
}
.lk-default-field input:focus-visible,
.lk-default-field textarea:focus-visible {
  outline: none;
  border-color: var(--lk-accent);
  box-shadow: 0 0 0 2px var(--lk-accent-ring, color-mix(in oklab, var(--lk-accent) 22%, transparent));
}
.lk-default-response__tile {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 96px;
  padding: 12px;
  border: 1px dashed var(--lk-border);
  border-radius: 10px;
  background: var(--lk-bg-2);
  color: var(--lk-fg-2);
  font: 600 13px var(--lk-ff);
  cursor: pointer;
}
.lk-default-response__tile:hover:not(:disabled) {
  border-color: var(--lk-accent);
  color: var(--lk-accent);
}
.lk-default-response__tile:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.lk-default-response__tile-plus {
  font-size: 20px;
  line-height: 1;
}
.lk-default-response__add {
  justify-self: start;
  padding: 8px 14px;
  border: 1px solid var(--lk-accent);
  border-radius: 8px;
  background: var(--lk-accent-soft, color-mix(in oklab, var(--lk-accent) 12%, transparent));
  color: var(--lk-accent);
  font: 600 12.5px var(--lk-ff);
  cursor: pointer;
}
.lk-default-response__add:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
`;

export function DecisionEngineEditor({ engineId, projectId }: { engineId: string; projectId: string }) {
  // NOTE(Phase F/G — Decision Card v2): the Workshop Engine editor is superseded by the embedded
  // "Perguntas & Decisão" layout on the agent (agent.decisionGraph). The Engine router was removed
  // in Phase D; this component renders an inert "not found" state until it is deleted in Phase F/G.
  const query = {
    data: [] as Array<{ id: string; name: string; description: string; revision: number; isDefault: boolean; graph: DecisionGraphV1 }>,
    isLoading: false,
  };
  const engine = query.data.find((item) => item.id === engineId);
  const utils = trpc.useUtils();
  const save = { mutateAsync: async (_input: unknown) => undefined, isPending: false as boolean };
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [graph, setGraph] = useState<DecisionGraphV1 | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-sync local edit state only when switching engine or when a saved revision changes.
  useEffect(() => {
    if (!engine) return;
    setName(engine.name);
    setDescription(engine.description);
    setGraph(engine.graph);
    setError(null);
  }, [engine?.id, engine?.revision]);
  if (query.isLoading)
    return (
      <div style={engineScrollAreaStyle}>
        <main className="lk-agent-runtime">
          <p>{uiText('engineEditor.loading')}</p>
        </main>
      </div>
    );
  if (!engine || !graph)
    return (
      <div style={engineScrollAreaStyle}>
        <main className="lk-agent-runtime">
          <p>{uiText('engineEditor.notFound')}</p>
        </main>
      </div>
    );

  const questionCount = graph.nodes.filter((node) => node.kind === 'choice' || node.kind === 'noul' || node.kind === 'score').length;
  const defaultResponses = graph.defaultResponses ?? [];
  const setDefaultResponses = (next: DefaultResponse[]) => setGraph({ ...graph, defaultResponses: next });

  const persist = async () => {
    const parsed = DecisionGraphV1Schema.safeParse(graph);
    if (!parsed.success) return setError(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));
    try {
      await save.mutateAsync({
        id: engine.id,
        projectId,
        expectedRevision: engine.revision,
        name,
        description,
        graph: parsed.data,
      });
      setError(null);
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };
  return (
    <div style={engineScrollAreaStyle}>
      <style>{engineEditorCss}</style>
      <main className="lk-agent-runtime" aria-label={`Engine ${engine.name}`}>
        <header>
          <div className="lk-engine-title">
            <input
              ref={nameInputRef}
              className="lk-engine-title__input"
              aria-label={uiText('engineEditor.engineName')}
              value={name}
              disabled={engine.isDefault}
              onInput={(event) => setName(event.currentTarget.value)}
            />
            {engine.isDefault ? null : (
              <button
                type="button"
                className="lk-engine-title__edit"
                aria-label={uiText('engineEditor.editName')}
                title={uiText('engineEditor.editName')}
                onClick={() => {
                  nameInputRef.current?.focus();
                  nameInputRef.current?.select();
                }}
              >
                ✎
              </button>
            )}
            <button
              type="button"
              className="lk-engine-title__edit"
              aria-label={uiText('engineEditor.info')}
              title={uiText('engineEditor.info')}
              onClick={() => setInfoOpen(true)}
            >
              ⓘ
            </button>
          </div>
        </header>
        {infoOpen ? (
          <EngineModal title={uiText('engineEditor.howItWorks')} onClose={() => setInfoOpen(false)}>
            <p>{uiText('engineEditor.injectedIntro')}</p>
            <ul className="lk-agent-runtime__inject-list">
              <li>{uiText('engineEditor.injectSystemPrompt')}</li>
              <li>{uiText('engineEditor.injectTools')}</li>
              <li>{uiText('engineEditor.injectQuestion')}</li>
            </ul>
            <p>{uiText('engineEditor.oneQuestionAtATime')}</p>
            <p>{uiText('engineEditor.dynamicCatalogs')}</p>
            <aside className="lk-agent-runtime__callout" aria-label={uiText('engineEditor.decisionCalloutTitle')}>
              <strong>{uiText('engineEditor.decisionCalloutTitle')}</strong>
              <p>{uiText('engineEditor.decisionCalloutBody')}</p>
              <ul className="lk-agent-runtime__inject-list">
                <li>{uiText('engineEditor.decisionFanOut')}</li>
                <li>{uiText('engineEditor.decisionAssembly')}</li>
                <li>{uiText('engineEditor.decisionRouting')}</li>
                <li>{uiText('engineEditor.decisionCost')}</li>
              </ul>
            </aside>
            <aside className="lk-agent-runtime__callout" aria-label={uiText('engineEditor.calloutTitle')}>
              <strong>{uiText('engineEditor.calloutTitle')}</strong>
              <p>{uiText('engineEditor.calloutBody')}</p>
              <p>{uiText('engineEditor.calloutRouting')}</p>
            </aside>
            <p>
              {uiText('engineEditor.flowSummary', {
                entry: graph.entryNodeId ?? uiText('engineEditor.flowSummaryNoEntry'),
                steps: questionCount,
                paths: graph.edges.filter((edge) => edge.enabled).length,
              })}
              {engine.isDefault ? uiText('engineEditor.flowSummaryReadOnly') : uiText('engineEditor.flowSummaryEditable')}
            </p>
            <p>
              {uiText('engineEditor.limits', {
                steps: graph.maxSteps,
                calls: graph.maxProviderCalls,
              })}
            </p>
          </EngineModal>
        ) : null}
        {engine.isDefault ? (
          <>
            <p className="lk-agent-runtime__revision">{uiText('engineEditor.readOnlyNotice')}</p>
            <DefaultResponsesSection responses={defaultResponses} readOnly onChange={() => undefined} />
            <section className="lk-agent-runtime__graph-editor" aria-label={uiText('engineEditor.readOnlyGraphLabel')}>
              <DecisionGraphEditor graph={graph} onChange={() => undefined} preview />
            </section>
          </>
        ) : (
          <>
            <DefaultResponsesSection responses={defaultResponses} onChange={setDefaultResponses} />
            <section className="lk-agent-runtime__graph-editor" aria-label={uiText('engineEditor.graphLabel')}>
              <DecisionGraphEditor graph={graph} onChange={setGraph} errors={error ? [error] : []} />
            </section>
            {error ? <p role="alert">{error}</p> : null}
            <button type="button" disabled={save.isPending} onClick={() => void persist()}>
              {uiText('engineEditor.save')}
            </button>
          </>
        )}
      </main>
    </div>
  );
}

/**
 * Lightweight floating modal (overlay + Esc/backdrop close) following the same
 * conventions as the shared ConfirmDialog, kept local to this self-contained editor.
 */
function EngineModal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);
  return (
    <div className="lk-engine-modal-overlay">
      <button
        type="button"
        aria-label={uiText('engineEditor.modalClose')}
        tabIndex={-1}
        onClick={onClose}
        style={{
          position: 'absolute',
          inset: 0,
          border: 0,
          background: 'transparent',
          cursor: 'default',
        }}
      />
      <section className="lk-engine-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="lk-engine-modal__head">
          <h3>{title}</h3>
          <button type="button" className="lk-engine-modal__close" aria-label={uiText('engineEditor.modalClose')} onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="lk-engine-modal__body">{children}</div>
        {footer ? <div className="lk-engine-modal__foot">{footer}</div> : null}
      </section>
    </div>
  );
}

/**
 * Ready-made responses editor hosted on the engine. Reads/writes
 * `graph.defaultResponses` (max 16). Same UX as the former agent-side card, now
 * scoped to the engine so the responses travel with the graph snapshot.
 */
function DefaultResponsesSection({
  responses,
  onChange,
  readOnly = false,
}: {
  responses: DefaultResponse[];
  onChange: (responses: DefaultResponse[]) => void;
  readOnly?: boolean;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newText, setNewText] = useState('');
  const closeAdd = () => {
    setAddOpen(false);
    setNewLabel('');
    setNewText('');
  };
  const canAdd = Boolean(newLabel.trim() && newText.trim()) && responses.length < 16;
  const submitAdd = () => {
    if (!canAdd) return;
    onChange([...responses, { id: crypto.randomUUID(), label: newLabel.trim(), text: newText.trim() }]);
    closeAdd();
  };
  return (
    <section className="lk-agent-runtime__graph-editor" aria-label={uiText('engineEditor.responsesTitle')}>
      <header>
        <h3>{uiText('engineEditor.responsesTitle')}</h3>
        {readOnly ? <p className="lk-agent-runtime__revision">{uiText('engineEditor.responsesReadOnly')}</p> : null}
      </header>
      <div className="lk-default-responses">
        {responses.map((response, index) => (
          <div key={response.id} className="lk-default-response">
            <div className="lk-default-response__head">
              <span className="lk-default-response__badge">{uiText('engineEditor.responseBadge', { index: index + 1 })}</span>
              {readOnly ? null : (
                <button type="button" className="lk-default-response__remove" onClick={() => onChange(responses.filter((item) => item.id !== response.id))}>
                  {uiText('engineEditor.responseRemove')}
                </button>
              )}
            </div>
            <label className="lk-default-field">
              <span>{uiText('engineEditor.responseLabel')}</span>
              <input
                aria-label={`Label ${response.id}`}
                value={response.label}
                maxLength={120}
                readOnly={readOnly}
                placeholder={uiText('engineEditor.responseLabelHint')}
                onInput={(event) => onChange(responses.map((item) => (item.id === response.id ? { ...item, label: event.currentTarget.value } : item)))}
              />
            </label>
            <label className="lk-default-field">
              <span>{uiText('engineEditor.responseText')}</span>
              <textarea
                aria-label={`Response ${response.id}`}
                value={response.text}
                maxLength={4000}
                readOnly={readOnly}
                onInput={(event) => onChange(responses.map((item) => (item.id === response.id ? { ...item, text: event.currentTarget.value } : item)))}
              />
            </label>
          </div>
        ))}
        {readOnly ? null : (
          <button
            type="button"
            className="lk-default-response__tile"
            aria-label={uiText('engineEditor.responseAdd')}
            disabled={responses.length >= 16}
            onClick={() => setAddOpen(true)}
          >
            <span className="lk-default-response__tile-plus" aria-hidden="true">
              +
            </span>
            {uiText('engineEditor.responseAdd')}
          </button>
        )}
      </div>
      {addOpen ? (
        <EngineModal
          title={uiText('engineEditor.responseNewTitle')}
          onClose={closeAdd}
          footer={
            <button type="button" className="lk-default-response__add" disabled={!canAdd} onClick={submitAdd}>
              {uiText('engineEditor.responseAdd')}
            </button>
          }
        >
          <label className="lk-default-field">
            <span>{uiText('engineEditor.responseLabel')}</span>
            <input
              aria-label={uiText('engineEditor.responseNewLabel')}
              placeholder={uiText('engineEditor.responseLabelHint')}
              value={newLabel}
              maxLength={120}
              onInput={(event) => setNewLabel(event.currentTarget.value)}
            />
          </label>
          <label className="lk-default-field">
            <span>{uiText('engineEditor.responseText')}</span>
            <textarea
              aria-label={uiText('engineEditor.responseNewText')}
              placeholder={uiText('engineEditor.responseTextHint')}
              value={newText}
              maxLength={4000}
              onInput={(event) => setNewText(event.currentTarget.value)}
            />
          </label>
        </EngineModal>
      ) : null}
    </section>
  );
}
