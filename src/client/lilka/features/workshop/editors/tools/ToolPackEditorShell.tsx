import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

export function ToolPackEditorShell({
  packRef,
  projectId,
  toast,
}: {
  packRef: string;
  projectId: string;
  toast: {
    showSuccess: (message: string) => void;
    showError: (message: string) => void;
  };
}) {
  const utils = trpc.useUtils();
  const catalog = trpc.customToolRouter.list.useQuery({ projectId });
  const pack = catalog.data?.packs.find((item) => item.ref === packRef);
  const tools = (catalog.data?.tools ?? []).filter((tool) => tool.packRef === packRef);
  const [definition, setDefinition] = useState('');
  useEffect(() => {
    if (pack?.artifact) setDefinition(JSON.stringify(pack.artifact, null, 2));
  }, [pack]);
  const save = trpc.customToolRouter.savePack.useMutation({
    onSuccess: () => {
      void utils.customToolRouter.list.invalidate({ projectId });
      toast.showSuccess('Nova revisão imutável do pack salva.');
    },
    onError: (error) => toast.showError(error.message),
  });
  const enabled = trpc.customToolRouter.setEnabled.useMutation({
    onSuccess: () => {
      void utils.customToolRouter.list.invalidate({ projectId });
    },
    onError: (error) => toast.showError(error.message),
  });
  if (!pack)
    return (
      <main style={panelStyle}>
        <InlineStatus icon="Refresh">Carregando pack...</InlineStatus>
      </main>
    );
  return (
    <main style={panelStyle}>
      <header style={headerStyle}>
        <div>
          <h2 style={{ margin: 0 }}>{pack.name}</h2>
          <span style={mutedStyle}>
            {pack.version} · {pack.status} · {pack.digest.slice(0, 12)}
          </span>
        </div>
        <Button
          onClick={() => {
            try {
              save.mutate({ projectId, artifact: JSON.parse(definition) });
            } catch {
              toast.showError('A definição do pack não é JSON válido.');
            }
          }}
        >
          Salvar revisão
        </Button>
      </header>
      <section style={sectionStyle}>
        <p style={mutedStyle}>O pack e seu digest permanecem íntegros. Tools podem ser desabilitadas localmente depois da instalação.</p>
        {tools.map((tool) => (
          <article key={tool.ref ?? tool.id} style={cardStyle}>
            <div>
              <strong>{tool.displayName ?? tool.name}</strong>
              <div style={mutedStyle}>
                {tool.runtimeName} · {tool.status}
              </div>
            </div>
            <Button
              variant="ghost"
              onClick={() =>
                enabled.mutate({
                  projectId,
                  toolRef: tool.ref ?? '',
                  enabled: tool.status === 'disabled',
                })
              }
            >
              {tool.status === 'disabled' ? 'Ativar' : 'Desabilitar'}
            </Button>
          </article>
        ))}
        <label style={{ display: 'grid', gap: 6, fontSize: 13 }}>
          Manifesto do pack
          <textarea
            aria-label="Definição JSON do pack"
            spellCheck={false}
            style={editorStyle}
            value={definition}
            onChange={(event) => setDefinition(event.target.value)}
          />
        </label>
      </section>
    </main>
  );
}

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
const mutedStyle: React.CSSProperties = {
  color: 'var(--lk-fg-muted)',
  fontSize: 12,
};
const cardStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 12,
};
const editorStyle: React.CSSProperties = {
  width: '100%',
  minHeight: 480,
  resize: 'vertical',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-subtle)',
  color: 'var(--lk-fg)',
  padding: 12,
  fontFamily: 'var(--lk-font-mono)',
};
