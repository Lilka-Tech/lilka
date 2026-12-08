import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { SecretReferenceInput } from '@/client/lilka/components/molecules/SecretReferenceField/SecretReferenceInput';
import { SecretReferenceTextarea } from '@/client/lilka/components/molecules/SecretReferenceField/SecretReferenceTextarea';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ResourceEditorShell } from '../../ResourceEditorShell';
import { TOOL_SECTIONS } from '../../workshop.types';
import { DotAgentsToolEditor } from './DotAgentsToolEditor';
import { parseDotAgentsToolId } from './dotagentsToolId';

export function ToolEditorShell({
  toolRef,
  section,
  projectId,
  toast,
  onSectionChange,
  onSelectResource,
}: {
  toolRef: string;
  section: string;
  projectId: string;
  onSectionChange: (section: string) => void;
  onSelectResource?: (id: string) => void;
  toast: {
    showSuccess: (message: string) => void;
    showError: (message: string) => void;
  };
}) {
  const parsedDotId = parseDotAgentsToolId(toolRef);
  if (parsedDotId) {
    return (
      <DotAgentsToolShell
        scope={parsedDotId.scope}
        packSlug={parsedDotId.packSlug}
        slug={parsedDotId.slug}
        projectId={projectId}
        section={section}
        onSectionChange={onSectionChange}
        onSelectResource={onSelectResource}
        toast={toast}
      />
    );
  }
  return (
    <CustomToolEditorShell
      toolRef={toolRef}
      section={section}
      projectId={projectId}
      scopeProjectId={projectId}
      onSectionChange={onSectionChange}
      toast={toast}
    />
  );
}

function DotAgentsToolShell({
  scope,
  packSlug,
  slug,
  projectId,
  section,
  onSectionChange,
  onSelectResource,
  toast,
}: {
  scope: 'user' | 'project';
  packSlug: string | null;
  slug: string;
  projectId: string;
  section: string;
  onSectionChange: (section: string) => void;
  onSelectResource?: (id: string) => void;
  toast: {
    showSuccess: (message: string) => void;
    showError: (message: string) => void;
  };
}) {
  const scopedQuery = trpc.toolRouter.listScopedTools.useQuery({ projectId });
  const match = scopedQuery.data?.tools.find((entry) => entry.scope === scope && entry.slug === slug && (entry.packSlug ?? null) === packSlug);
  if (scopedQuery.isLoading) {
    return (
      <section style={panelStyle}>
        <InlineStatus icon="Refresh">{uiText('workshop.loading.tool.00d257')}</InlineStatus>
      </section>
    );
  }
  if (scopedQuery.isError) {
    return (
      <div style={panelStyle}>
        <InlineStatus tone="error">{scopedQuery.error.message}</InlineStatus>
        <Button onClick={() => void scopedQuery.refetch()}>{uiText('components.try.again.04fc24')}</Button>
      </div>
    );
  }
  if (!match) {
    return (
      <div style={panelStyle}>
        <InlineStatus>{uiText('workshop.tool.notFoundInDotAgents')}</InlineStatus>
      </div>
    );
  }
  const def = match.definition as Record<string, unknown>;
  const kind = String(def.kind ?? 'builtin');
  const customRef = typeof def.ref === 'string' && def.ref.trim().length > 0 ? def.ref.trim() : null;
  if (kind !== 'builtin' && kind !== 'smart' && customRef) {
    return (
      <CustomToolEditorShell
        toolRef={customRef}
        section={section}
        projectId={projectId}
        scopeProjectId={scope === 'project' ? projectId : null}
        onSectionChange={onSectionChange}
        toast={toast}
      />
    );
  }
  return <DotAgentsToolEditor tool={match} projectId={projectId} toast={toast} onSelectTool={onSelectResource} onDeleted={() => onSelectResource?.('')} />;
}

function CustomToolEditorShell({
  toolRef,
  section,
  projectId,
  scopeProjectId,
  toast,
  onSectionChange,
}: {
  toolRef: string;
  section: string;
  projectId: string;
  scopeProjectId: string | null;
  onSectionChange: (section: string) => void;
  toast: {
    showSuccess: (message: string) => void;
    showError: (message: string) => void;
  };
}) {
  const utils = trpc.useUtils();
  const catalog = trpc.customToolRouter.list.useQuery({ projectId: scopeProjectId });
  const tool = catalog.data?.tools.find((item) => item.ref === toolRef);
  const extraSecretNames = useMemo(() => {
    const manifest = tool?.permissionManifest as { secrets?: unknown } | null | undefined;
    return Array.isArray(manifest?.secrets) ? manifest.secrets.filter((entry): entry is string => typeof entry === 'string') : [];
  }, [tool?.permissionManifest]);
  const initialArtifact = useMemo(
    () =>
      tool
        ? {
            schemaVersion: 1,
            type: 'tool',
            ref: tool.ref,
            name: tool.displayName ?? tool.name,
            runtimeName: tool.runtimeName,
            description: tool.description,
            version: tool.version,
            inputSchema: tool.parametersSchema,
            outputSchema: tool.outputSchema,
            executor: tool.executor,
            permissions: tool.permissionManifest,
            compatibility: tool.compatibility,
            publisher: null,
            source: tool.source === 'marketplace' && tool.origin ? tool.origin : { type: 'local' },
          }
        : null,
    [tool],
  );
  const [definition, setDefinition] = useState('');
  const [testInput, setTestInput] = useState('{}');
  const [testResult, setTestResult] = useState('');
  const [secretName, setSecretName] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const initialDefinition = initialArtifact ? JSON.stringify(initialArtifact, null, 2) : '';
  useEffect(() => {
    if (initialDefinition) setDefinition(initialDefinition);
  }, [initialDefinition]);

  const save = trpc.customToolRouter.saveTool.useMutation({
    onSuccess: () => {
      void utils.customToolRouter.list.invalidate();
      void utils.toolRouter.listScopedTools.invalidate();
      toast.showSuccess(uiText('workshop.revision.saved.review.capabilities.before.approving.the.new.digest.dd67c1'));
    },
    onError: (error) => toast.showError(error.message),
  });
  const test = trpc.customToolRouter.test.useMutation({
    onSettled: () => utils.customToolRouter.traces.invalidate({ projectId: scopeProjectId, toolRef }),
    onSuccess: (result) => setTestResult(JSON.stringify(result, null, 2)),
    onError: (error) => setTestResult(JSON.stringify({ error: error.message }, null, 2)),
  });
  const setSecret = trpc.customToolRouter.setSecret.useMutation({
    onSuccess: () => {
      setSecretValue('');
      void utils.customToolRouter.list.invalidate();
      toast.showSuccess(uiText('workshop.secret.saved.only.on.this.machine.b9ef4e'));
    },
    onError: (error) => toast.showError(error.message),
  });
  const secrets = trpc.customToolRouter.secretStatus.useQuery({
    projectId: scopeProjectId,
    toolRef,
  });
  const revisions = trpc.customToolRouter.revisions.useQuery({
    projectId: scopeProjectId,
    toolRef,
  });
  const traces = trpc.customToolRouter.traces.useQuery({
    projectId: scopeProjectId,
    toolRef,
    limit: 50,
  });
  const approve = trpc.customToolRouter.approve.useMutation({
    onSuccess: () => {
      void utils.customToolRouter.list.invalidate();
      void utils.toolRouter.listScopedTools.invalidate();
      toast.showSuccess(uiText('workshop.capabilities.approved.for.this.version.and.digest.63735f'));
    },
    onError: (error) => toast.showError(error.message),
  });

  if (catalog.isLoading)
    return (
      <section style={panelStyle}>
        <InlineStatus icon="Refresh">{uiText('workshop.loading.tool.00d257')}</InlineStatus>
      </section>
    );
  if (catalog.isError)
    return (
      <div style={panelStyle}>
        <InlineStatus tone="error">{catalog.error.message}</InlineStatus>
        <Button onClick={() => void catalog.refetch()}>{uiText('components.try.again.04fc24')}</Button>
      </div>
    );
  if (!tool)
    return (
      <div style={panelStyle}>
        <InlineStatus>{uiText('workshop.tool.not.found.in.this.project.c06a45')}</InlineStatus>
      </div>
    );
  const executor = tool.executor as { type?: string; runtime?: string } | null;
  // Current hosts cannot observe/enforce every declared script capability.
  // Keep the UI aligned with the runtime trace instead of trusting manifest claims.
  const degraded =
    executor?.type === 'script' ||
    (executor?.type === 'composition' && traces.data?.some((trace) => trace.digest === tool.digest && trace.enforcement === 'degraded'));
  const parsed = parseDefinition(definition);
  const hasDraftChanges = JSON.stringify(parsed) !== JSON.stringify(initialArtifact);
  const actionPending = save.isPending || approve.isPending || test.isPending;
  const unsavedChangesHint = uiText('workshop.unsaved.changes.save.the.revision.before.approving.or.running.e28b95');
  const patch = (update: Record<string, unknown>) => {
    if (!parsed) return;
    setDefinition(JSON.stringify({ ...parsed, ...update }, null, 2));
  };
  const patchExecutor = (update: Record<string, unknown>) => {
    if (!parsed) return;
    setDefinition(
      JSON.stringify(
        {
          ...parsed,
          executor: {
            ...(parsed.executor as Record<string, unknown>),
            ...update,
          },
        },
        null,
        2,
      ),
    );
  };

  return (
    <ResourceEditorShell
      resourceType="tools"
      saveStatus={save.isPending ? 'saving' : save.isError ? 'error' : hasDraftChanges ? 'dirty' : 'saved'}
      resourceName={tool.displayName ?? tool.name}
      resourceDescription={tool.description}
      sections={TOOL_SECTIONS}
      activeSection={section}
      onSectionChange={onSectionChange}
      headerActions={
        <Inline gap={8} wrap align="stretch">
          <Button
            onClick={() => {
              try {
                save.mutate({
                  projectId: scopeProjectId,
                  artifact: JSON.parse(definition),
                  approve: false,
                });
              } catch {
                toast.showError(uiText('workshop.the.definition.is.not.valid.json.b167af'));
              }
            }}
            disabled={actionPending || !hasDraftChanges}
            title={uiText('workshop.save.the.definition.as.a.revision.this.does.not.a190b8')}
          >
            {save.isPending ? uiText('workshop.saving.revision.7ea543') : uiText('workshop.save.revision.9316f0')}
          </Button>
          <Button
            variant="default"
            title={uiText('workshop.authorize.the.capabilities.of.the.saved.revision.and.current.8ede5b')}
            onClick={() => approve.mutate({ projectId: scopeProjectId, toolRef })}
            disabled={actionPending || hasDraftChanges || tool.status === 'ready'}
          >
            {approve.isPending ? uiText('components.approving.19f73f') : uiText('components.approve.capabilities.518226')}
          </Button>
        </Inline>
      }
    >
      <div style={panelStyle}>
        {hasDraftChanges ? (
          <InlineStatus tone="warning" style={{ marginBottom: 12 }}>
            {unsavedChangesHint}
          </InlineStatus>
        ) : null}
        {degraded ? (
          <div style={warningStyle}>
            <strong>{uiText('components.enforcement.degraded.883c4d')}</strong>{' '}
            {uiText('workshop.timeout.minimal.environment.limits.and.redaction.remain.active.but.8253d8')}
          </div>
        ) : null}
        {section === 'test' ? (
          executor?.type === 'cognitive-runtime' ? (
            <Text as="p" size={12} tone="muted" leading={1.5} style={{ margin: 0 }}>
              {uiText('workshop.cognitiveRuntimeTool.testDisabled.a1c062')}
            </Text>
          ) : (
            <section style={sectionStyle}>
              <label style={labelStyle}>
                Input JSON
                <textarea style={editorStyle} value={testInput} onChange={(event) => setTestInput(event.target.value)} />
              </label>
              <Button
                disabled={actionPending || hasDraftChanges || tool.status !== 'ready'}
                title={hasDraftChanges ? unsavedChangesHint : undefined}
                onClick={() => {
                  try {
                    test.mutate({
                      projectId: scopeProjectId,
                      toolRef,
                      input: JSON.parse(testInput),
                    });
                  } catch {
                    setTestResult('{"error":"Input inválido"}');
                  }
                }}
              >
                {test.isPending ? uiText('components.running.95f229') : uiText('workshop.run.with.test.identity.e8bc26')}
              </Button>
              <label style={labelStyle}>
                {uiText('components.output.logs.and.enforcement.f3cd30')}
                <textarea readOnly style={editorStyle} value={testResult} />
              </label>
            </section>
          )
        ) : section === 'traces' ? (
          <section style={sectionStyle}>
            <p style={mutedStyle}>{uiText('workshop.each.execution.records.revision.digest.executor.and.enforcement.without.1bd74b')}</p>
            {traces.isLoading ? (
              <p role="status">{uiText('harness.implementation.ui.11')}</p>
            ) : traces.isError ? (
              <p role="alert">
                {uiText('harness.implementation.ui.10')}{' '}
                <button type="button" onClick={() => void traces.refetch()}>
                  {uiText('harness.implementation.ui.01')}
                </button>
              </p>
            ) : !traces.data?.length ? (
              <p role="status">{uiText('harness.implementation.ui.12')}</p>
            ) : null}
            {(traces.data ?? []).map((trace) => (
              <article key={trace.id} style={cardStyle}>
                <strong>{trace.status}</strong> · {trace.source === 'workshop' ? 'teste do Workshop' : trace.source} · {trace.executor} · {trace.enforcement} ·{' '}
                {trace.durationMs}ms
                <div style={mutedStyle}>
                  {new Date(trace.createdAt).toLocaleString(UI_LOCALE)} · {trace.digest.slice(0, 12)}
                </div>
                {trace.error ? <pre style={preStyle}>{JSON.stringify(trace.error, null, 2)}</pre> : null}
              </article>
            ))}
          </section>
        ) : section === 'revisions' ? (
          <section style={sectionStyle}>
            {revisions.isLoading ? (
              <p role="status">{uiText('harness.implementation.ui.14')}</p>
            ) : revisions.isError ? (
              <p role="alert">
                {uiText('harness.implementation.ui.13')}{' '}
                <button type="button" onClick={() => void revisions.refetch()}>
                  {uiText('harness.implementation.ui.01')}
                </button>
              </p>
            ) : !revisions.data?.length ? (
              <p role="status">{uiText('harness.implementation.ui.15')}</p>
            ) : null}
            {(revisions.data ?? []).map((revision) => (
              <article key={revision.id} style={cardStyle}>
                <strong>{revision.version}</strong> · {revision.digest}
                <div style={mutedStyle}>{new Date(revision.createdAt).toLocaleString(UI_LOCALE)}</div>
              </article>
            ))}
          </section>
        ) : section === 'security' ? (
          <section style={sectionStyle}>
            <p style={mutedStyle}>{uiText('components.declared.capabilities.4ed4f1')}</p>
            <pre style={preStyle}>{JSON.stringify(tool.permissionManifest, null, 2)}</pre>
            <p style={mutedStyle}>
              Secrets:{' '}
              {(secrets.data ?? [])
                .map((item) => `${item.name}: ${item.configured ? uiText('components.configured.c94bb0') : uiText('console.pending.76603d')}`)
                .join(', ') || uiText('workshop.none.006e5b')}
              {uiText('components.values.never.enter.the.harness.9fe22c')}
            </p>
            <Inline gap={8} align="stretch">
              <input
                style={inputStyle}
                aria-label={uiText('workshop.secret.name.f3fae4')}
                placeholder={uiText('workshop.declared.name.5ef05c')}
                value={secretName}
                onChange={(event) => setSecretName(event.target.value)}
              />
              <input
                style={inputStyle}
                aria-label={uiText('components.local.secret.value.41dc90')}
                type="password"
                placeholder={uiText('components.local.value.5a2a94')}
                value={secretValue}
                onChange={(event) => setSecretValue(event.target.value)}
              />
              <Button
                onClick={() =>
                  setSecret.mutate({
                    projectId: scopeProjectId,
                    toolRef,
                    name: secretName,
                    value: secretValue,
                  })
                }
              >
                {uiText('workshop.save.secret.fe01dc')}
              </Button>
            </Inline>
          </section>
        ) : (
          <section style={sectionStyle}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 4 }}>
              <Button variant="ghost" onClick={() => setAdvanced((value) => !value)}>
                {advanced ? uiText('components.guided.editor.cc102d') : uiText('workshop.advanced.json.4ab32a')}
              </Button>
            </div>
            {advanced || !parsed ? (
              <SecretReferenceTextarea
                aria-label={uiText('workshop.tool.json.definition.cff342')}
                projectId={projectId}
                extraSecretNames={extraSecretNames}
                spellCheck={false}
                style={{ ...editorStyle, minHeight: 520 }}
                value={definition}
                onChange={setDefinition}
              />
            ) : (
              <GuidedToolEditor artifact={parsed} patch={patch} patchExecutor={patchExecutor} projectId={projectId} extraSecretNames={extraSecretNames} />
            )}
          </section>
        )}
      </div>
    </ResourceEditorShell>
  );
}

function parseDefinition(value: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function GuidedToolEditor({
  artifact,
  patch,
  patchExecutor,
  projectId,
  extraSecretNames,
}: {
  artifact: Record<string, unknown>;
  patch: (update: Record<string, unknown>) => void;
  patchExecutor: (update: Record<string, unknown>) => void;
  projectId: string;
  extraSecretNames: string[];
}) {
  const executor = artifact.executor as Record<string, unknown>;
  const type = String(executor.type ?? 'http');
  const setType = (next: string) => {
    const defaults: Record<string, Record<string, unknown>> = {
      http: {
        type: 'http',
        method: 'GET',
        url: 'https://example.com',
        headers: {},
        query: {},
        responseType: 'json',
        allowRedirects: false,
        maxRedirects: 3,
      },
      mcp: {
        type: 'mcp',
        serverRequirementRef: 'mcp.server',
        remoteToolName: 'tool',
        input: '$input',
      },
      composition: {
        type: 'composition',
        nodes: [
          {
            id: 'step',
            toolRef: 'local.tool.ref',
            dependsOn: [],
            input: '$input',
            retries: 0,
          },
        ],
      },
      script: {
        type: 'script',
        runtime: 'typescript',
        entrypoint: 'index.ts',
        files: {
          'index.ts': 'const input = await Bun.stdin.json();\nconsole.log(JSON.stringify(input));\n',
        },
      },
      'cognitive-runtime': {
        type: 'cognitive-runtime',
        behaviorKey: 'reasoning-auxiliary',
      },
    };
    patch({ executor: defaults[next] });
  };
  return (
    <div style={sectionStyle}>
      <div style={gridStyle}>
        <Field
          label={uiText('account.name.13030d')}
          value={String(artifact.name ?? '')}
          onChange={(name) => patch({ name })}
          projectId={projectId}
          extraSecretNames={extraSecretNames}
        />
        <Field
          label="runtimeName"
          value={String(artifact.runtimeName ?? '')}
          onChange={(runtimeName) => patch({ runtimeName })}
          projectId={projectId}
          extraSecretNames={extraSecretNames}
        />
        <Field
          label={uiText('console.version.eb428e')}
          value={String(artifact.version ?? '')}
          onChange={(version) => patch({ version })}
          projectId={projectId}
          extraSecretNames={extraSecretNames}
        />
        <label style={labelStyle}>
          Executor
          <select className="lk-select lk-control-compact" value={type} onChange={(event) => setType(event.target.value)}>
            <option value="http">HTTP</option>
            <option value="mcp">MCP</option>
            <option value="composition">{uiText('workshop.composition.894081')}</option>
            <option value="script">Script</option>
            <option value="cognitive-runtime">{uiText('workshop.cognitiveRuntimeTool.a1c050')}</option>
          </select>
        </label>
      </div>
      <div style={labelStyle}>
        {uiText('components.description.469768')}
        <SecretReferenceTextarea
          aria-label={uiText('components.description.469768')}
          projectId={projectId}
          extraSecretNames={extraSecretNames}
          style={{ ...editorStyle, minHeight: 90 }}
          value={String(artifact.description ?? '')}
          onChange={(description) => patch({ description })}
        />
      </div>
      {type === 'http' ? (
        <div style={gridStyle}>
          <Field
            label="URL"
            value={String(executor.url ?? '')}
            onChange={(url) => patchExecutor({ url })}
            projectId={projectId}
            extraSecretNames={extraSecretNames}
          />
          <Field
            label={uiText('workshop.method.49ddd8')}
            value={String(executor.method ?? 'GET')}
            onChange={(method) => patchExecutor({ method })}
            projectId={projectId}
            extraSecretNames={extraSecretNames}
          />
        </div>
      ) : null}
      {type === 'mcp' ? (
        <div style={gridStyle}>
          <Field
            label={uiText('components.mcp.requirement.2aa3d3')}
            value={String(executor.serverRequirementRef ?? '')}
            onChange={(serverRequirementRef) => patchExecutor({ serverRequirementRef })}
            projectId={projectId}
            extraSecretNames={extraSecretNames}
          />
          <Field
            label={uiText('components.remote.tool.535706')}
            value={String(executor.remoteToolName ?? '')}
            onChange={(remoteToolName) => patchExecutor({ remoteToolName })}
            projectId={projectId}
            extraSecretNames={extraSecretNames}
          />
        </div>
      ) : null}
      {type === 'cognitive-runtime' ? (
        <div style={gridStyle}>
          <Field
            label={uiText('workshop.cognitiveRuntimeTool.behaviorKey.a1c051')}
            value={String(executor.behaviorKey ?? 'reasoning-auxiliary')}
            onChange={(behaviorKey) => patchExecutor({ behaviorKey })}
            projectId={projectId}
            extraSecretNames={extraSecretNames}
          />
          <Text as="p" size={11} tone="muted" leading={1.45} style={{ margin: 0, gridColumn: '1 / -1' }}>
            {uiText('workshop.cognitiveRuntimeTool.help.a1c052')}
          </Text>
        </div>
      ) : null}
      {type === 'script' ? (
        <>
          <div style={gridStyle}>
            <Field
              label="Runtime"
              value={String(executor.runtime ?? '')}
              onChange={(runtime) => patchExecutor({ runtime })}
              projectId={projectId}
              extraSecretNames={extraSecretNames}
            />
            <Field
              label="Entrypoint"
              value={String(executor.entrypoint ?? '')}
              onChange={(entrypoint) => patchExecutor({ entrypoint })}
              projectId={projectId}
              extraSecretNames={extraSecretNames}
            />
          </div>
          <div style={labelStyle}>
            {uiText('workshop.json.files.2a2b09')}
            <SecretReferenceTextarea
              aria-label={uiText('workshop.json.files.2a2b09')}
              projectId={projectId}
              extraSecretNames={extraSecretNames}
              style={{ ...editorStyle, minHeight: 260 }}
              value={JSON.stringify(executor.files ?? {}, null, 2)}
              onChange={(raw) => {
                try {
                  patchExecutor({ files: JSON.parse(raw) });
                } catch {
                  /* keep last valid files */
                }
              }}
            />
          </div>
        </>
      ) : null}
      {type === 'composition' ? (
        <CompositionEditor
          nodes={Array.isArray(executor.nodes) ? executor.nodes : []}
          onChange={(nodes) => patchExecutor({ nodes })}
          projectId={projectId}
          extraSecretNames={extraSecretNames}
        />
      ) : null}
      <div style={gridStyle}>
        <div style={labelStyle}>
          {uiText('workshop.tool.inputJsonSchema')}
          <SecretReferenceTextarea
            aria-label={uiText('workshop.tool.inputJsonSchema')}
            projectId={projectId}
            extraSecretNames={extraSecretNames}
            style={editorStyle}
            value={JSON.stringify(artifact.inputSchema ?? {}, null, 2)}
            onChange={(raw) => {
              try {
                patch({ inputSchema: JSON.parse(raw) });
              } catch {
                /* keep last valid schema */
              }
            }}
          />
        </div>
        <div style={labelStyle}>
          {uiText('workshop.tool.outputJsonSchema')}
          <SecretReferenceTextarea
            aria-label={uiText('workshop.tool.outputJsonSchema')}
            projectId={projectId}
            extraSecretNames={extraSecretNames}
            style={editorStyle}
            value={JSON.stringify(artifact.outputSchema ?? null, null, 2)}
            onChange={(raw) => {
              try {
                patch({ outputSchema: JSON.parse(raw) });
              } catch {
                /* keep last valid schema */
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}

type CompositionNodeDraft = {
  id: string;
  toolRef: string;
  dependsOn: string[];
  input?: unknown;
  retries: number;
};

function CompositionEditor({
  nodes,
  onChange,
  projectId,
  extraSecretNames,
}: {
  nodes: unknown[];
  onChange: (nodes: CompositionNodeDraft[]) => void;
  projectId: string;
  extraSecretNames: string[];
}) {
  const drafts = nodes as CompositionNodeDraft[];
  const graphError = validateCompositionDraft(drafts);
  const update = (index: number, patch: Partial<CompositionNodeDraft>) =>
    onChange(drafts.map((node, current) => (current === index ? { ...node, ...patch } : node)));
  return (
    <section style={sectionStyle} aria-label={uiText('components.visual.dag.editor.27861a')}>
      <Inline justify="between" align="center">
        <div>
          <strong>{uiText('workshop.composition.workflow.c58bf4')}</strong>
          <div style={mutedStyle}>{uiText('workshop.each.card.is.a.node.dependencies.can.run.in.dcb2ea')}</div>
        </div>
        <Button
          variant="default"
          onClick={() =>
            onChange([
              ...drafts,
              {
                id: `step_${drafts.length + 1}`,
                toolRef: '',
                dependsOn: [],
                input: '$input',
                retries: 0,
              },
            ])
          }
        >
          {uiText('workshop.add.node.e91800')}
        </Button>
      </Inline>
      {graphError ? (
        <InlineStatus icon="Flag">{graphError}</InlineStatus>
      ) : (
        <InlineStatus icon="Check">{uiText('workshop.valid.acyclic.dag.758c9c')}</InlineStatus>
      )}
      <div style={gridStyle}>
        {drafts.map((node, index) => (
          <article key={node.id} style={cardStyle}>
            <Field
              label={uiText('workshop.node.id.afb599')}
              value={node.id}
              onChange={(id) => update(index, { id })}
              projectId={projectId}
              extraSecretNames={extraSecretNames}
            />
            <Field
              label="Tool ref"
              value={node.toolRef}
              onChange={(toolRef) => update(index, { toolRef })}
              projectId={projectId}
              extraSecretNames={extraSecretNames}
            />
            <Field
              label={uiText('workshop.depends.on.comma.separated.2ea019')}
              value={(node.dependsOn ?? []).join(', ')}
              onChange={(value) =>
                update(index, {
                  dependsOn: value
                    .split(',')
                    .map((item) => item.trim())
                    .filter(Boolean),
                })
              }
              projectId={projectId}
              extraSecretNames={extraSecretNames}
            />
            <label style={labelStyle}>
              Retries
              <input
                style={inputStyle}
                type="number"
                min={0}
                max={5}
                value={node.retries ?? 0}
                onChange={(event) => update(index, { retries: Number(event.target.value) })}
              />
            </label>
            <div style={labelStyle}>
              {uiText('components.input.mapping.39e96e')}
              <SecretReferenceTextarea
                aria-label={uiText('components.input.mapping.39e96e')}
                projectId={projectId}
                extraSecretNames={extraSecretNames}
                style={{ ...editorStyle, minHeight: 90 }}
                value={typeof node.input === 'string' ? node.input : JSON.stringify(node.input ?? '$input', null, 2)}
                onChange={(raw) => {
                  try {
                    update(index, { input: JSON.parse(raw) });
                  } catch {
                    update(index, { input: raw });
                  }
                }}
              />
            </div>
            <Button variant="ghost" onClick={() => onChange(drafts.filter((_, current) => current !== index))}>
              {uiText('workshop.remove.node.89a78e')}
            </Button>
          </article>
        ))}
      </div>
    </section>
  );
}

function validateCompositionDraft(nodes: CompositionNodeDraft[]): string | null {
  if (!nodes.length) return uiText('workshop.add.at.least.one.node.1588ff');
  const ids = new Set(nodes.map((node) => node.id));
  if (ids.size !== nodes.length) return uiText('workshop.node.ids.must.be.unique.0b6d69');
  if (nodes.some((node) => !node.id || !node.toolRef)) return uiText('workshop.every.node.needs.an.id.and.tool.reference.288018');
  if (nodes.some((node) => node.dependsOn.some((dependency) => !ids.has(dependency))))
    return uiText('workshop.a.dependency.points.to.a.nonexistent.node.6378f1');
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return false;
    if (visited.has(id)) return true;
    visiting.add(id);
    if (byId.get(id)?.dependsOn.some((dependency) => !visit(dependency))) return false;
    visiting.delete(id);
    visited.add(id);
    return true;
  };
  return nodes.every((node) => visit(node.id)) ? null : uiText('workshop.the.graph.contains.a.cycle.0ef52c');
}

function Field({
  label,
  value,
  onChange,
  projectId,
  extraSecretNames,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  projectId: string;
  extraSecretNames: string[];
}) {
  return (
    <div style={labelStyle}>
      {label}
      <SecretReferenceInput aria-label={label} projectId={projectId} extraSecretNames={extraSecretNames} style={inputStyle} value={value} onChange={onChange} />
    </div>
  );
}

const platform = () => (navigator.userAgent.includes('Mac') ? 'darwin' : navigator.userAgent.includes('Win') ? 'win32' : 'linux');
const panelStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  overflow: 'auto',
  padding: 24,
  background: 'var(--lk-bg)',
};
const sectionStyle: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 };
const labelStyle: React.CSSProperties = {
  display: 'grid',
  gap: 6,
  fontSize: 13,
};
const mutedStyle: React.CSSProperties = {
  color: 'var(--lk-fg-3)',
  fontSize: 12,
};
const editorStyle: React.CSSProperties = {
  width: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
  minHeight: 180,
  resize: 'vertical',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: 12,
  fontFamily: 'var(--lk-ff-mono)',
};
const preStyle: React.CSSProperties = {
  ...editorStyle,
  whiteSpace: 'pre-wrap',
};
const warningStyle: React.CSSProperties = {
  padding: 12,
  marginBottom: 16,
  border: '1px solid var(--lk-warning)',
  borderRadius: 8,
  color: 'var(--lk-warning-fg)',
  background: 'var(--lk-warning-bg)',
};
const cardStyle: React.CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 12,
  background: 'var(--lk-bg-2)',
};
const gridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: 12,
};
