import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

export function ToolEditorShell({
  toolRef,
  section,
  projectId,
  toast,
}: {
  toolRef: string;
  section: string;
  projectId: string;
  toast: {
    showSuccess: (message: string) => void;
    showError: (message: string) => void;
  };
}) {
  const utils = trpc.useUtils();
  const catalog = trpc.customToolRouter.list.useQuery({ projectId });
  const tool = catalog.data?.tools.find((item) => item.ref === toolRef);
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
  useEffect(() => {
    if (initialArtifact) setDefinition(JSON.stringify(initialArtifact, null, 2));
  }, [initialArtifact]);

  const save = trpc.customToolRouter.saveTool.useMutation({
    onSuccess: () => {
      void utils.customToolRouter.list.invalidate({ projectId });
      toast.showSuccess('Revisão salva. Revise as capabilities antes de aprovar o novo digest.');
    },
    onError: (error) => toast.showError(error.message),
  });
  const test = trpc.customToolRouter.test.useMutation({
    onSuccess: (result) => setTestResult(JSON.stringify(result, null, 2)),
    onError: (error) => setTestResult(JSON.stringify({ error: error.message }, null, 2)),
  });
  const setSecret = trpc.customToolRouter.setSecret.useMutation({
    onSuccess: () => {
      setSecretValue('');
      toast.showSuccess('Secret salvo somente nesta máquina.');
    },
    onError: (error) => toast.showError(error.message),
  });
  const secrets = trpc.customToolRouter.secretStatus.useQuery({
    projectId,
    toolRef,
  });
  const revisions = trpc.customToolRouter.revisions.useQuery({
    projectId,
    toolRef,
  });
  const traces = trpc.customToolRouter.traces.useQuery({
    projectId,
    toolRef,
    limit: 50,
  });
  const approve = trpc.customToolRouter.approve.useMutation({
    onSuccess: () => {
      void utils.customToolRouter.list.invalidate({ projectId });
      toast.showSuccess('Capabilities aprovadas para esta versão e digest.');
    },
    onError: (error) => toast.showError(error.message),
  });

  if (catalog.isLoading || !tool)
    return (
      <main style={panelStyle}>
        <InlineStatus icon="Refresh">Carregando tool...</InlineStatus>
      </main>
    );
  const executor = tool.executor as { type?: string; runtime?: string } | null;
  const degraded =
    executor?.type === 'script' && (tool.compatibility as { enforcement?: Record<string, string> } | null)?.enforcement?.[platform()] !== 'enforced';
  const parsed = parseDefinition(definition);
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
    <main style={panelStyle}>
      <header style={headerStyle}>
        <div>
          <h2 style={{ margin: 0 }}>{tool.displayName ?? tool.name}</h2>
          <span style={mutedStyle}>
            {executor?.type ?? 'unresolved'} · {tool.version} · {tool.status}
          </span>
        </div>
        <Button
          onClick={() => {
            try {
              save.mutate({
                projectId,
                artifact: JSON.parse(definition),
                approve: false,
              });
            } catch {
              toast.showError('A definição não é JSON válido.');
            }
          }}
          disabled={save.isPending}
        >
          Salvar revisão
        </Button>
        <Button variant="default" onClick={() => approve.mutate({ projectId, toolRef })} disabled={approve.isPending || tool.status === 'ready'}>
          Aprovar capabilities
        </Button>
      </header>
      {degraded ? (
        <div style={warningStyle}>
          <strong>Enforcement degradado.</strong> Timeout, ambiente mínimo, limites e redação continuam ativos, mas filesystem, rede ou subprocessos não estão
          tecnicamente isolados nesta plataforma.
        </div>
      ) : null}
      {section === 'test' ? (
        <section style={sectionStyle}>
          <label style={labelStyle}>
            Input JSON
            <textarea style={editorStyle} value={testInput} onChange={(event) => setTestInput(event.target.value)} />
          </label>
          <Button
            onClick={() => {
              try {
                test.mutate({
                  projectId,
                  toolRef,
                  input: JSON.parse(testInput),
                });
              } catch {
                setTestResult('{"error":"Input inválido"}');
              }
            }}
          >
            Executar com identidade de teste
          </Button>
          <label style={labelStyle}>
            Output, logs e enforcement
            <textarea readOnly style={editorStyle} value={testResult} />
          </label>
        </section>
      ) : section === 'traces' ? (
        <section style={sectionStyle}>
          <p style={mutedStyle}>Cada execução registra revisão, digest, executor e enforcement sem persistir argumentos, outputs ou secrets.</p>
          {(traces.data ?? []).map((trace) => (
            <article key={trace.id} style={cardStyle}>
              <strong>{trace.status}</strong> · {trace.executor} · {trace.enforcement} · {trace.durationMs}ms
              <div style={mutedStyle}>
                {new Date(trace.createdAt).toLocaleString()} · {trace.digest.slice(0, 12)}
              </div>
              {trace.error ? <pre style={preStyle}>{JSON.stringify(trace.error, null, 2)}</pre> : null}
            </article>
          ))}
        </section>
      ) : section === 'revisions' ? (
        <section style={sectionStyle}>
          {(revisions.data ?? []).map((revision) => (
            <article key={revision.id} style={cardStyle}>
              <strong>{revision.version}</strong> · {revision.digest}
              <div style={mutedStyle}>{new Date(revision.createdAt).toLocaleString()}</div>
            </article>
          ))}
        </section>
      ) : section === 'security' ? (
        <section style={sectionStyle}>
          <p style={mutedStyle}>Capabilities declaradas</p>
          <pre style={preStyle}>{JSON.stringify(tool.permissionManifest, null, 2)}</pre>
          <p style={mutedStyle}>
            Secrets: {(secrets.data ?? []).map((item) => `${item.name}: ${item.configured ? 'configurado' : 'pendente'}`).join(', ') || 'nenhum'}. Valores nunca
            entram no Harness.
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <input placeholder="Nome declarado" value={secretName} onChange={(event) => setSecretName(event.target.value)} />
            <input type="password" placeholder="Valor local" value={secretValue} onChange={(event) => setSecretValue(event.target.value)} />
            <Button
              onClick={() =>
                setSecret.mutate({
                  projectId,
                  toolRef,
                  name: secretName,
                  value: secretValue,
                })
              }
            >
              Salvar secret
            </Button>
          </div>
        </section>
      ) : (
        <section style={sectionStyle}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <p style={mutedStyle}>A versão é imutável. Salvar um digest novo exige revisão explícita das capabilities.</p>
            <Button variant="ghost" onClick={() => setAdvanced((value) => !value)}>
              {advanced ? 'Editor guiado' : 'JSON avançado'}
            </Button>
          </div>
          {advanced || !parsed ? (
            <textarea
              aria-label="Definição JSON da tool"
              spellCheck={false}
              style={{ ...editorStyle, minHeight: 520 }}
              value={definition}
              onChange={(event) => setDefinition(event.target.value)}
            />
          ) : (
            <GuidedToolEditor artifact={parsed} patch={patch} patchExecutor={patchExecutor} />
          )}
        </section>
      )}
    </main>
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
}: {
  artifact: Record<string, unknown>;
  patch: (update: Record<string, unknown>) => void;
  patchExecutor: (update: Record<string, unknown>) => void;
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
    };
    patch({ executor: defaults[next] });
  };
  return (
    <div style={sectionStyle}>
      <div style={gridStyle}>
        <Field label="Nome" value={String(artifact.name ?? '')} onChange={(name) => patch({ name })} />
        <Field label="runtimeName" value={String(artifact.runtimeName ?? '')} onChange={(runtimeName) => patch({ runtimeName })} />
        <Field label="Versão" value={String(artifact.version ?? '')} onChange={(version) => patch({ version })} />
        <label style={labelStyle}>
          Executor
          <select value={type} onChange={(event) => setType(event.target.value)}>
            <option value="http">HTTP</option>
            <option value="mcp">MCP</option>
            <option value="composition">Composição</option>
            <option value="script">Script</option>
          </select>
        </label>
      </div>
      <label style={labelStyle}>
        Descrição
        <textarea
          style={{ ...editorStyle, minHeight: 90 }}
          value={String(artifact.description ?? '')}
          onChange={(event) => patch({ description: event.target.value })}
        />
      </label>
      {type === 'http' ? (
        <div style={gridStyle}>
          <Field label="URL" value={String(executor.url ?? '')} onChange={(url) => patchExecutor({ url })} />
          <Field label="Método" value={String(executor.method ?? 'GET')} onChange={(method) => patchExecutor({ method })} />
        </div>
      ) : null}
      {type === 'mcp' ? (
        <div style={gridStyle}>
          <Field
            label="Requisito MCP"
            value={String(executor.serverRequirementRef ?? '')}
            onChange={(serverRequirementRef) => patchExecutor({ serverRequirementRef })}
          />
          <Field label="Tool remota" value={String(executor.remoteToolName ?? '')} onChange={(remoteToolName) => patchExecutor({ remoteToolName })} />
        </div>
      ) : null}
      {type === 'script' ? (
        <>
          <div style={gridStyle}>
            <Field label="Runtime" value={String(executor.runtime ?? '')} onChange={(runtime) => patchExecutor({ runtime })} />
            <Field label="Entrypoint" value={String(executor.entrypoint ?? '')} onChange={(entrypoint) => patchExecutor({ entrypoint })} />
          </div>
          <label style={labelStyle}>
            Arquivos JSON
            <textarea
              style={{ ...editorStyle, minHeight: 260 }}
              value={JSON.stringify(executor.files ?? {}, null, 2)}
              onChange={(event) => {
                try {
                  patchExecutor({ files: JSON.parse(event.target.value) });
                } catch {
                  /* keep last valid files */
                }
              }}
            />
          </label>
        </>
      ) : null}
      {type === 'composition' ? (
        <CompositionEditor nodes={Array.isArray(executor.nodes) ? executor.nodes : []} onChange={(nodes) => patchExecutor({ nodes })} />
      ) : null}
      <div style={gridStyle}>
        <label style={labelStyle}>
          Input JSON Schema
          <textarea
            style={editorStyle}
            value={JSON.stringify(artifact.inputSchema ?? {}, null, 2)}
            onChange={(event) => {
              try {
                patch({ inputSchema: JSON.parse(event.target.value) });
              } catch {
                /* keep last valid schema */
              }
            }}
          />
        </label>
        <label style={labelStyle}>
          Output JSON Schema
          <textarea
            style={editorStyle}
            value={JSON.stringify(artifact.outputSchema ?? null, null, 2)}
            onChange={(event) => {
              try {
                patch({ outputSchema: JSON.parse(event.target.value) });
              } catch {
                /* keep last valid schema */
              }
            }}
          />
        </label>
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

function CompositionEditor({ nodes, onChange }: { nodes: unknown[]; onChange: (nodes: CompositionNodeDraft[]) => void }) {
  const drafts = nodes as CompositionNodeDraft[];
  const graphError = validateCompositionDraft(drafts);
  const update = (index: number, patch: Partial<CompositionNodeDraft>) =>
    onChange(drafts.map((node, current) => (current === index ? { ...node, ...patch } : node)));
  return (
    <section style={sectionStyle} aria-label="Editor visual do DAG">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <div>
          <strong>Fluxo da composição</strong>
          <div style={mutedStyle}>Cada card é um nó; dependências podem executar em paralelo quando ficam prontas.</div>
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
          Adicionar nó
        </Button>
      </div>
      {graphError ? <InlineStatus icon="Flag">{graphError}</InlineStatus> : <InlineStatus icon="Check">DAG válido e acíclico</InlineStatus>}
      <div style={gridStyle}>
        {drafts.map((node, index) => (
          <article key={node.id} style={cardStyle}>
            <Field label="ID do nó" value={node.id} onChange={(id) => update(index, { id })} />
            <Field label="Tool ref" value={node.toolRef} onChange={(toolRef) => update(index, { toolRef })} />
            <Field
              label="Depende de (vírgulas)"
              value={(node.dependsOn ?? []).join(', ')}
              onChange={(value) =>
                update(index, {
                  dependsOn: value
                    .split(',')
                    .map((item) => item.trim())
                    .filter(Boolean),
                })
              }
            />
            <label style={labelStyle}>
              Retries
              <input type="number" min={0} max={5} value={node.retries ?? 0} onChange={(event) => update(index, { retries: Number(event.target.value) })} />
            </label>
            <label style={labelStyle}>
              Mapping de input
              <textarea
                style={{ ...editorStyle, minHeight: 90 }}
                value={typeof node.input === 'string' ? node.input : JSON.stringify(node.input ?? '$input', null, 2)}
                onChange={(event) => {
                  try {
                    update(index, { input: JSON.parse(event.target.value) });
                  } catch {
                    update(index, { input: event.target.value });
                  }
                }}
              />
            </label>
            <Button variant="ghost" onClick={() => onChange(drafts.filter((_, current) => current !== index))}>
              Remover nó
            </Button>
          </article>
        ))}
      </div>
    </section>
  );
}

function validateCompositionDraft(nodes: CompositionNodeDraft[]): string | null {
  if (!nodes.length) return 'Adicione pelo menos um nó.';
  const ids = new Set(nodes.map((node) => node.id));
  if (ids.size !== nodes.length) return 'IDs de nós devem ser únicos.';
  if (nodes.some((node) => !node.id || !node.toolRef)) return 'Todo nó precisa de ID e tool ref.';
  if (nodes.some((node) => node.dependsOn.some((dependency) => !ids.has(dependency)))) return 'Há uma dependência que aponta para um nó inexistente.';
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
  return nodes.every((node) => visit(node.id)) ? null : 'O grafo contém um ciclo.';
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label style={labelStyle}>
      {label}
      <input value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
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
const headerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 16,
  marginBottom: 18,
};
const sectionStyle: React.CSSProperties = { display: 'grid', gap: 12 };
const labelStyle: React.CSSProperties = {
  display: 'grid',
  gap: 6,
  fontSize: 13,
};
const mutedStyle: React.CSSProperties = {
  color: 'var(--lk-fg-muted)',
  fontSize: 12,
};
const editorStyle: React.CSSProperties = {
  width: '100%',
  minHeight: 180,
  resize: 'vertical',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-subtle)',
  color: 'var(--lk-fg)',
  padding: 12,
  fontFamily: 'var(--lk-font-mono)',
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
  background: 'var(--lk-bg-subtle)',
};
const gridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: 12,
};
