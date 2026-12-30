import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { EvalRunMode } from '@/server/shared/enums/evals/eval-run-mode.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { evalCardStyle } from '../evalUiShared';

export function EvalSuitesTab({ projectId, onRunCreated }: { projectId: string | null; onRunCreated: (runId: string) => void }) {
  const utils = trpc.useUtils();
  const suitesQuery = trpc.evalRouter.listSuites.useQuery({ projectId, scope: 'all' });
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [newSlug, setNewSlug] = useState('');
  const [newName, setNewName] = useState('');
  const [newTargetRef, setNewTargetRef] = useState('agent:lilkagent');
  const [newTargetType, setNewTargetType] = useState<EvalTargetType>(EvalTargetType.AGENT_PROMPT);
  const [newMode, setNewMode] = useState<EvalRunMode>(EvalRunMode.LIGHTWEIGHT);
  const [newCasePrompt, setNewCasePrompt] = useState('');
  const [newCaseContains, setNewCaseContains] = useState('');

  const suites = suitesQuery.data ?? [];
  const activeSuite = useMemo(() => suites.find((s) => s.slug === selectedSlug) ?? suites[0] ?? null, [suites, selectedSlug]);

  const saveSuite = trpc.evalRouter.saveSuite.useMutation({
    onSuccess: (saved) => {
      void utils.evalRouter.listSuites.invalidate();
      setSelectedSlug(saved.slug);
      setNewSlug('');
      setNewName('');
      setErrorMessage(null);
      setStatusMessage(uiText('evals.suites.saved', { slug: saved.slug }));
    },
    onError: (err) => setErrorMessage(err.message),
  });

  const saveCase = trpc.evalRouter.saveCase.useMutation({
    onSuccess: () => {
      void utils.evalRouter.listSuites.invalidate();
      setNewCasePrompt('');
      setNewCaseContains('');
      setErrorMessage(null);
      setStatusMessage(uiText('evals.suites.caseAdded'));
    },
    onError: (err) => setErrorMessage(err.message),
  });

  const deleteSuite = trpc.evalRouter.deleteSuite.useMutation({
    onSuccess: () => {
      void utils.evalRouter.listSuites.invalidate();
      setSelectedSlug(null);
      setErrorMessage(null);
      setStatusMessage(uiText('evals.suites.deleted'));
    },
    onError: (err) => setErrorMessage(err.message),
  });

  const runSuite = trpc.evalRouter.runSuite.useMutation({
    onSuccess: (result) => {
      void utils.evalRouter.listRuns.invalidate();
      setErrorMessage(null);
      setStatusMessage(uiText('evals.suites.runFinished', { status: result.run.status }));
      onRunCreated(result.run.id);
    },
    onError: (err) => setErrorMessage(err.message),
  });

  const installPack = trpc.triggerRouter.installOfficialTriggerPack.useMutation({
    onSuccess: () => {
      void utils.triggerRouter.listTriggerPacks.invalidate();
      void utils.triggerRouter.listOfficialTriggerPacks.invalidate();
      setErrorMessage(null);
      setStatusMessage(uiText('evals.suites.packInstalled'));
    },
    onError: (err) => setErrorMessage(err.message),
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {errorMessage ? <InlineStatus tone="error">{errorMessage}</InlineStatus> : null}
      {statusMessage ? <InlineStatus tone="success">{statusMessage}</InlineStatus> : null}

      <div style={{ ...evalCardStyle, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
          <span>{uiText('evals.suites.slug')}</span>
          <input value={newSlug} onChange={(e) => setNewSlug(e.target.value)} placeholder="prompt-smoke" style={inputStyle} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
          <span>{uiText('evals.suites.name')}</span>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Prompt Smoke" style={inputStyle} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
          <span>{uiText('evals.suites.targetRef')}</span>
          <input value={newTargetRef} onChange={(e) => setNewTargetRef(e.target.value)} placeholder="agent:lilkagent" style={inputStyle} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
          <span>{uiText('evals.suites.mode')}</span>
          <select className="lk-select lk-control-compact" value={newMode} onChange={(e) => setNewMode(e.target.value as EvalRunMode)}>
            <option value={EvalRunMode.LIGHTWEIGHT}>lightweight</option>
            <option value={EvalRunMode.SANDBOX}>sandbox</option>
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
          <span>{uiText('evals.proposal.targetType')}</span>
          <select className="lk-select lk-control-compact" value={newTargetType} onChange={(e) => setNewTargetType(e.target.value as EvalTargetType)}>
            <option value={EvalTargetType.AGENT_PROMPT}>agent_prompt</option>
            <option value={EvalTargetType.SKILL}>skill</option>
            <option value={EvalTargetType.AGENCY}>agency</option>
            <option value={EvalTargetType.HOOK}>hook</option>
            <option value={EvalTargetType.TOOL}>tool</option>
            <option value={EvalTargetType.MEMORY}>memory</option>
          </select>
        </label>
        <Button
          size="sm"
          variant="primary"
          disabled={!newSlug.trim() || saveSuite.isPending}
          onClick={() =>
            saveSuite.mutate({
              scope: projectId ? 'project' : 'user',
              projectId,
              suite: {
                id: newSlug.trim(),
                name: newName.trim() || newSlug.trim(),
                targetType: newTargetType,
                targetRef: newTargetRef.trim() || 'agent:lilkagent',
                mode: newMode,
                kind: 'capability',
                trials: 1,
                thresholds: {},
                sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
                tags: [],
              },
              cases: [],
            })
          }
        >
          {uiText('evals.suites.create')}
        </Button>
      </div>

      {suitesQuery.isLoading ? <InlineStatus compact>{uiText('evals.suites.loading')}</InlineStatus> : null}

      {!suitesQuery.isLoading && suites.length === 0 ? (
        <div style={evalCardStyle}>
          <EmptyState icon="Sparkles" title={uiText('evals.suites.emptyTitle')} description={uiText('evals.suites.emptyDescription')} density="inline" />
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 10 }}>
            <Button
              size="sm"
              variant="ghost"
              disabled={installPack.isPending}
              onClick={() =>
                installPack.mutate({
                  packSlug: 'lilka-evals',
                  scope: projectId ? 'project' : 'user',
                  projectId,
                })
              }
            >
              {uiText('evals.suites.installOfficialPack')}
            </Button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 280px) 1fr', gap: 12 }}>
          <div style={{ ...evalCardStyle, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {suites.map((suite) => (
              <button
                key={`${suite.scope}:${suite.slug}`}
                type="button"
                onClick={() => setSelectedSlug(suite.slug)}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: '1px solid var(--lk-border)',
                  background: activeSuite?.slug === suite.slug ? 'var(--lk-accent-soft)' : 'transparent',
                  color: 'var(--lk-fg)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 13 }}>{suite.suite.name}</div>
                <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2 }}>
                  {suite.slug} · {suite.suite.mode} · {suite.cases.length} cases
                </div>
              </button>
            ))}
          </div>

          {activeSuite ? (
            <div style={{ ...evalCardStyle, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Text as="div" size={14} weight={700}>
                  {activeSuite.suite.name}
                </Text>
                <Chip>{activeSuite.scope}</Chip>
                <Chip>{activeSuite.suite.mode}</Chip>
                <Chip>{activeSuite.suite.kind}</Chip>
                <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={runSuite.isPending}
                    onClick={() =>
                      runSuite.mutate({
                        suiteSlug: activeSuite.slug,
                        scope: activeSuite.scope,
                        projectId,
                      })
                    }
                  >
                    {runSuite.isPending ? uiText('evals.suites.running') : uiText('evals.suites.run')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={deleteSuite.isPending}
                    onClick={() => deleteSuite.mutate({ scope: activeSuite.scope, projectId, slug: activeSuite.slug })}
                  >
                    {uiText('chat.delete.8e7c13')}
                  </Button>
                </div>
              </div>

              <Text as="div" size={12} tone="muted">
                {activeSuite.suite.targetType} · {activeSuite.suite.targetRef} · {activeSuite.suiteDir}
              </Text>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {activeSuite.cases.map((evalCase) => (
                  <div key={evalCase.id} style={{ border: '1px solid var(--lk-border)', borderRadius: 10, padding: 10 }}>
                    <div style={{ fontWeight: 600, fontSize: 12 }}>
                      {evalCase.title} <span style={{ color: 'var(--lk-fg-3)', fontWeight: 400 }}>({evalCase.id})</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--lk-fg-2)', marginTop: 4 }}>{evalCase.prompt}</div>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--lk-border)', paddingTop: 10 }}>
                <Text as="div" size={12} weight={600}>
                  {uiText('evals.suites.addCase')}
                </Text>
                <input
                  value={newCasePrompt}
                  onChange={(e) => setNewCasePrompt(e.target.value)}
                  placeholder={uiText('evals.suites.casePromptPlaceholder')}
                  style={inputStyle}
                />
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    value={newCaseContains}
                    onChange={(e) => setNewCaseContains(e.target.value)}
                    placeholder={uiText('evals.suites.caseExpectedPlaceholder')}
                    style={{ ...inputStyle, flex: 1 }}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!newCasePrompt.trim() || saveCase.isPending}
                    onClick={() =>
                      saveCase.mutate({
                        scope: activeSuite.scope,
                        projectId,
                        suiteSlug: activeSuite.slug,
                        evalCase: {
                          id: `case-${Date.now()}`,
                          title: newCasePrompt.trim().slice(0, 48),
                          prompt: newCasePrompt.trim(),
                          tags: [],
                          compareSkillLift: false,
                          graders: newCaseContains.trim()
                            ? [{ type: 'contains', value: newCaseContains.trim(), caseSensitive: false }]
                            : [{ type: 'llm_judge', rubric: 'Evaluate accuracy and completeness against the prompt.' }],
                        },
                      })
                    }
                  >
                    {uiText('evals.suites.saveCase')}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
