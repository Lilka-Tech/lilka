import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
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
  const memberRefs = new Set(pack?.artifact?.tools.map((tool) => tool.ref) ?? []);
  const tools = (catalog.data?.tools ?? []).filter((tool) => tool.packRef === packRef || (tool.ref !== null && memberRefs.has(tool.ref)));
  const [definition, setDefinition] = useState('');
  useEffect(() => {
    if (pack?.artifact) setDefinition(JSON.stringify(pack.artifact, null, 2));
  }, [pack]);
  const save = trpc.customToolRouter.savePack.useMutation({
    onSuccess: () => {
      void utils.customToolRouter.list.invalidate({ projectId });
      toast.showSuccess(uiText('workshop.new.immutable.pack.revision.saved.dca5af'));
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
      <section style={panelStyle}>
        <InlineStatus icon="Refresh">{uiText('workshop.loading.pack.4e8ac9')}</InlineStatus>
      </section>
    );
  return (
    <section style={panelStyle}>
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
              toast.showError(uiText('workshop.the.pack.definition.is.not.valid.json.0332cb'));
            }
          }}
        >
          {uiText('workshop.save.revision.9316f0')}
        </Button>
      </header>
      <section style={sectionStyle}>
        <p style={mutedStyle}>{uiText('workshop.the.pack.and.its.digest.remain.intact.tools.can.60ead4')}</p>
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
              {tool.status === 'disabled' ? uiText('console.enable.dbb3d0') : uiText('components.disable.f7a735')}
            </Button>
          </article>
        ))}
        <label style={{ display: 'grid', gap: 6, fontSize: 13 }}>
          {uiText('components.pack.manifest.941d53')}
          <textarea
            aria-label={uiText('workshop.pack.json.definition.9f9f7d')}
            spellCheck={false}
            style={editorStyle}
            value={definition}
            onChange={(event) => setDefinition(event.target.value)}
          />
        </label>
      </section>
    </section>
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
