import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type Rule = { projectId: string; authorized: true; kind: 'app' | 'domain' | 'folder'; value: string };

export function HistoryProjectRules({ rules, disabled, save }: { rules: Rule[]; disabled: boolean; save: (rules: Rule[]) => void }) {
  const projects = trpc.projectRouter.queryProjects.useQuery();
  return (
    <details style={{ marginTop: 12 }}>
      <summary>
        {uiText('memories.explicit.project.bindings.fa1326')}
        {rules.length})
      </summary>
      <p style={{ fontSize: 12 }}>{uiText('memories.linking.authorizes.the.corresponding.portion.to.feed.project.memory.db5404')}</p>
      <p style={{ fontSize: 12 }}>{uiText('memories.on.macos.the.identifier.is.the.bundle.id.on.2ac7a3')}</p>
      {rules.map((rule, index) => (
        <div key={`${rule.projectId}-${rule.kind}-${rule.value}-${index}`} style={{ marginBottom: 6, overflowWrap: 'anywhere' }}>
          {projects.data?.find((project) => project.id === rule.projectId)?.name ?? rule.projectId} · {rule.kind} · {rule.value}
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => save(rules.filter((_, position) => position !== index))}>
            {uiText('memories.revoke.binding.adfbdd')}
          </Button>
        </div>
      ))}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const rule: Rule = {
            projectId: String(values.get('project')),
            kind: values.get('kind') === 'folder' ? 'folder' : values.get('kind') === 'domain' ? 'domain' : 'app',
            value: String(values.get('value')).trim(),
            authorized: true,
          };
          if (!rule.value || rules.some((existing) => existing.projectId === rule.projectId && existing.kind === rule.kind && existing.value === rule.value))
            return;
          save([...rules, rule]);
        }}
      >
        <fieldset disabled={disabled || projects.isLoading || rules.length >= 200} style={{ border: 0, padding: 0 }}>
          <label>
            {uiText('console.project.a29580')}
            <select
              className="lk-select lk-control-compact"
              name="project"
              aria-label={uiText('memories.history.binding.project.edbc05')}
              required
              defaultValue=""
            >
              <option value="" disabled>
                {uiText('components.select.ba8aed')}
              </option>
              {projects.data?.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {uiText('components.rule.e6ee04')}
            <select className="lk-select lk-control-compact" name="kind" aria-label={uiText('memories.history.binding.type.e2a8b8')}>
              <option value="app">{uiText('components.app.window.identifier.ea6f5a')}</option>
              <option value="domain">{uiText('memories.site.domain.6ce95f')}</option>
              <option value="folder">{uiText('memories.project.folder.verified.document.bf5646')}</option>
            </select>
          </label>
          <label>
            {uiText('memories.match.db9bc8')}
            <input name="value" aria-label={uiText('memories.history.binding.value.d2c64e')} required maxLength={1024} style={inputStyle} />
          </label>
          <label style={{ display: 'block', fontSize: 12 }}>
            <input type="checkbox" required /> {uiText('memories.i.authorize.this.portion.of.my.history.to.feed.e87d2f')}
          </label>
          <Button size="sm" variant="ghost" type="submit">
            {uiText('memories.add.binding.23d644')}
          </Button>
        </fieldset>
      </form>
    </details>
  );
}
