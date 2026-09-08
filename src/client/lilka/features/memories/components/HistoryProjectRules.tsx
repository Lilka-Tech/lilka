import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';

type Rule = { projectId: string; authorized: true; kind: 'app' | 'domain' | 'folder'; value: string };

export function HistoryProjectRules({ rules, disabled, save }: { rules: Rule[]; disabled: boolean; save: (rules: Rule[]) => void }) {
  const projects = trpc.projectRouter.queryProjects.useQuery();
  return (
    <details style={{ marginTop: 12 }}>
      <summary>Vínculos explícitos com projetos ({rules.length})</summary>
      <p style={{ fontSize: 12 }}>
        Vincular autoriza o recorte correspondente a alimentar a memória do projeto, mesmo com Chronicles desligado. Se duas regras apontarem para projetos
        diferentes, o conteúdo permanece pessoal.
      </p>
      <p style={{ fontSize: 12 }}>
        No macOS, o identificador é o bundle ID; no Windows, o caminho do executável. Domínios e pastas só correspondem quando há metadados nativos
        verificáveis. A pasta deve ser um caminho canônico dentro do diretório atual do projeto. Sem documento identificado ou após mudança da pasta do projeto,
        o vínculo pode deixar de corresponder. A disponibilidade depende do aplicativo e das permissões; títulos de janela não são usados para inferir caminhos.
      </p>
      {rules.map((rule, index) => (
        <div key={`${rule.projectId}-${rule.kind}-${rule.value}-${index}`} style={{ marginBottom: 6, overflowWrap: 'anywhere' }}>
          {projects.data?.find((project) => project.id === rule.projectId)?.name ?? rule.projectId} · {rule.kind} · {rule.value}
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => save(rules.filter((_, position) => position !== index))}>
            Revogar vínculo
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
            Projeto
            <select name="project" aria-label="Projeto do vínculo de histórico" required defaultValue="" style={inputStyle}>
              <option value="" disabled>
                Selecione
              </option>
              {projects.data?.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Regra
            <select name="kind" aria-label="Tipo de vínculo de histórico" style={inputStyle}>
              <option value="app">Identificador do aplicativo/janela</option>
              <option value="domain">Domínio do site</option>
              <option value="folder">Pasta do projeto (documento verificado)</option>
            </select>
          </label>
          <label>
            Correspondência
            <input name="value" aria-label="Valor do vínculo de histórico" required maxLength={1024} style={inputStyle} />
          </label>
          <label style={{ display: 'block', fontSize: 12 }}>
            <input type="checkbox" required /> Autorizo este recorte do meu histórico a alimentar a memória deste projeto.
          </label>
          <Button size="sm" variant="ghost" type="submit">
            Adicionar vínculo
          </Button>
        </fieldset>
      </form>
    </details>
  );
}
