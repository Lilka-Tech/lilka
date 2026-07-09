import {
  ArrowRight,
  Brain,
  Check,
  Code2,
  FolderKanban,
  GitBranch,
  Library,
  MessageSquare,
  PanelLeft,
  Play,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { getWebsiteConfig } from './config';

const appSections = [
  ['Projects', FolderKanban],
  ['Chat', MessageSquare],
  ['Cowork', Sparkles],
  ['Gerenciar', Settings2],
  ['Harness', Play],
] as const;

export function App() {
  const { lilkaAppUrl } = getWebsiteConfig();

  return (
    <div className="site-shell">
      <Header lilkaAppUrl={lilkaAppUrl} />
      <main>
        <Hero lilkaAppUrl={lilkaAppUrl} />
        <Workspace />
        <Execution />
        <Memory />
        <Ecosystem />
        <Closing lilkaAppUrl={lilkaAppUrl} />
      </main>
      <Footer />
    </div>
  );
}

function Header({ lilkaAppUrl }: { lilkaAppUrl: string }) {
  return (
    <header className="site-header">
      <nav className="page-width nav-content" aria-label="Navegação principal">
        <a className="brand" href="#inicio" aria-label="Lilka, início">
          <span className="brand-mark">L</span>
          <span>Lilka</span>
        </a>
        <div className="nav-links">
          <a href="#workspace">Workspace</a>
          <a href="#execucao">Execução</a>
          <a href="#memoria">Memória</a>
          <a href="#ecossistema">Ecossistema</a>
        </div>
        <a className="button button-small" href={lilkaAppUrl}>
          Abrir Lilka <ArrowRight size={16} />
        </a>
      </nav>
    </header>
  );
}

function Hero({ lilkaAppUrl }: { lilkaAppUrl: string }) {
  return (
    <section id="inicio" className="hero page-width">
      <div className="hero-copy">
        <p className="eyebrow"><span /> Desktop AI workspace</p>
        <h1>O lugar onde seus projetos encontram a IA para trabalhar.</h1>
        <p className="hero-lede">
          Lilka reúne código, arquivos, conversas, agentes e validação em um espaço de trabalho feito para projetos reais, não para prompts soltos.
        </p>
        <div className="hero-actions">
          <a className="button" href={lilkaAppUrl}>Entrar no workspace <ArrowRight size={18} /></a>
          <a className="text-link" href="#workspace">Conhecer o fluxo <ArrowRight size={16} /></a>
        </div>
        <div className="hero-proof">
          <span><Check size={15} /> Contexto por projeto</span>
          <span><Check size={15} /> Agentes no seu ritmo</span>
          <span><Check size={15} /> Memória com escopo</span>
        </div>
      </div>
      <ProductPreview />
    </section>
  );
}

function ProductPreview() {
  return (
    <div className="product-preview" aria-label="Visão ilustrativa do workspace Lilka">
      <div className="preview-topbar">
        <div className="traffic-lights"><i /><i /><i /></div>
        <div className="preview-location">lilka / projeto-orion</div>
        <div className="preview-avatar">CL</div>
      </div>
      <div className="preview-body">
        <aside className="preview-rail">
          <div className="rail-logo">L</div>
          {appSections.map(([label, Icon], index) => <div className={`rail-item ${index === 0 ? 'is-active' : ''}`} key={label} title={label}><Icon size={17} /></div>)}
        </aside>
        <aside className="preview-projects">
          <div className="panel-title"><span>PROJECTS</span><span>+</span></div>
          <div className="project-row selected"><span className="project-dot violet" /> projeto-orion</div>
          <div className="project-row"><span className="project-dot green" /> lilka-core</div>
          <div className="project-row"><span className="project-dot amber" /> site-da-equipe</div>
          <div className="project-meta"><GitBranch size={13} /> main</div>
          <div className="file-stack">
            <div className="panel-title"><span>ARQUIVOS</span><PanelLeft size={14} /></div>
            <span><FolderKanban size={13} /> src</span>
            <span className="indented"><Code2 size={13} /> App.tsx</span>
            <span className="indented"><Code2 size={13} /> project.ts</span>
            <span><FolderKanban size={13} /> docs</span>
          </div>
        </aside>
        <section className="preview-workspace">
          <div className="workspace-tabs"><span className="tab active">Chat</span><span className="tab">Código</span><span className="tab">Tarefas</span><span className="tab">Harness</span></div>
          <div className="conversation">
            <div className="chat-line user"><span>Você</span><p>Mapeie a estrutura do projeto e proponha o próximo passo.</p></div>
            <div className="chat-line agent"><span><Sparkles size={14} /> arquiteta</span><p>Encontrei o fluxo principal e os pontos que precisam de validação.</p></div>
            <div className="tool-run"><Code2 size={14} /><span>Inspecionando <code>src/client</code></span><strong>Concluído</strong></div>
            <div className="chat-line agent compact"><p>Criei um plano com 3 tarefas e mantive tudo dentro da pasta do projeto.</p></div>
          </div>
          <div className="composer"><span>Converse ou delegue uma tarefa...</span><button aria-label="Enviar mensagem"><ArrowRight size={15} /></button></div>
        </section>
      </div>
      <div className="preview-status"><span><i /> Pronto</span><span>projeto-orion</span><span>3 tarefas</span><span>0 erros no Harness</span></div>
    </div>
  );
}

function Workspace() {
  return (
    <section id="workspace" className="section workspace-section">
      <div className="page-width split-intro">
        <div><p className="eyebrow">O projeto é a unidade de trabalho</p><h2>Contexto que não se perde quando a conversa muda.</h2></div>
        <p>Abra um projeto e tenha o seu diretório local, arquivos, código, tarefas, gravações e conversas no mesmo lugar. Lilka mantém essa fronteira explícita para que cada agente trabalhe no contexto certo.</p>
      </div>
      <div className="page-width workspace-layout">
        <div className="workspace-index">
          <div><FolderKanban size={21} /><h3>Projetos</h3><p>Um espaço por iniciativa, com histórico e artefatos próprios.</p></div>
          <div><Code2 size={21} /><h3>Código e arquivos</h3><p>Leitura, busca e escrita restritas à pasta configurada do projeto.</p></div>
          <div><GitBranch size={21} /><h3>Trabalho rastreável</h3><p>Decisões, tarefas e execução ficam próximos do que foi alterado.</p></div>
        </div>
        <div className="project-board">
          <div className="board-header"><span>projeto-orion</span><span className="board-path">~/work/projeto-orion</span></div>
          <div className="board-grid">
            <div className="board-column"><p>AGORA <b>2</b></p><article><span className="task-kind violet" /> Mapear fluxo de autenticação <small>arquitetura</small></article><article><span className="task-kind amber" /> Revisar contrato da API <small>backend</small></article></div>
            <div className="board-column"><p>EM EXECUÇÃO <b>1</b></p><article className="active-task"><span className="task-kind green" /> Validar telas do projeto <small><i /> cowork em andamento</small></article></div>
            <div className="board-column"><p>CONCLUÍDO <b>3</b></p><article><Check size={14} /> Adicionar cobertura do Harness</article><article><Check size={14} /> Registrar decisão técnica</article></div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Execution() {
  return (
    <section id="execucao" className="section execution-section">
      <div className="page-width execution-layout">
        <div className="execution-copy"><p className="eyebrow">Do raciocínio à execução</p><h2>Converse, delegue e acompanhe o trabalho acontecendo.</h2><p>Chat para pensar junto. Cowork para colocar agentes em tarefas. Harness para testar o que foi produzido. Lilka deixa claro o que cada agente viu, fez e entregou.</p><a className="text-link" href="#memoria">Como a memória entra no fluxo <ArrowRight size={16} /></a></div>
        <div className="execution-flow">
          <div className="flow-step"><span>01</span><MessageSquare size={22} /><div><h3>Chat</h3><p>Conversa ancorada no projeto.</p></div></div>
          <div className="flow-connector" />
          <div className="flow-step"><span>02</span><Sparkles size={22} /><div><h3>Cowork</h3><p>Agentes transformam intenção em tarefas.</p></div></div>
          <div className="flow-connector" />
          <div className="flow-step"><span>03</span><Play size={22} /><div><h3>Harness</h3><p>Validação antes de chamar de concluído.</p></div></div>
        </div>
      </div>
    </section>
  );
}

function Memory() {
  return (
    <section id="memoria" className="section memory-section">
      <div className="page-width memory-layout">
        <div className="memory-console"><div className="console-title"><Brain size={17} /> Memory Manager <span>escopo: projeto</span></div><div className="memory-record"><span>CONVERSA</span><p>Decisão: manter a validação do Harness antes do merge.</p></div><div className="memory-record highlighted"><span>MEMÓRIA EXTRAÍDA</span><p>O projeto usa validação por Harness para fechar tarefas de UI.</p><small><Check size={13} /> Pronta para revisão</small></div><div className="console-footer">A memória entra na próxima execução com o escopo certo.</div></div>
        <div className="memory-copy"><p className="eyebrow">Aprendizado com governança</p><h2>Memória e melhoria são partes do trabalho, não um detalhe escondido.</h2><p>Depois de uma conversa, Lilka pode extrair memória com escopo de usuário, projeto, agência ou agente. O Improvement Manager transforma o que vale repetir em propostas revisáveis para prompts e skills.</p><div className="memory-notes"><span><Check size={16} /> Contexto persistente sem vazar entre projetos</span><span><Check size={16} /> Propostas de melhoria antes de alterar comportamentos</span></div></div>
      </div>
    </section>
  );
}

function Ecosystem() {
  return (
    <section id="ecossistema" className="section ecosystem-section page-width">
      <div className="ecosystem-head"><p className="eyebrow">Aberto por desenho</p><h2>Escolha como o trabalho é executado.</h2><p>Use modelos locais, configure provedores e conecte agentes externos por ACP sem perder a identidade do agente Lilka, suas ferramentas, skills ou memória.</p></div>
      <div className="ecosystem-list">
        <article><Settings2 size={22} /><div><h3>Provedores e modelos</h3><p>Configure as opções que fazem sentido para o seu ambiente.</p></div><ArrowRight size={19} /></article>
        <article><Sparkles size={22} /><div><h3>Agentes por ACP</h3><p>Execução externa, contexto e governança dentro do Lilka.</p></div><ArrowRight size={19} /></article>
        <article><Library size={22} /><div><h3>Catálogos</h3><p>Skills, agências e aparências para moldar o seu workspace.</p></div><ArrowRight size={19} /></article>
      </div>
    </section>
  );
}

function Closing({ lilkaAppUrl }: { lilkaAppUrl: string }) {
  return <section className="closing"><div className="page-width closing-inner"><p className="eyebrow">Seu próximo projeto começa aqui</p><h2>Menos troca de contexto. Mais trabalho que chega ao fim.</h2><a className="button button-light" href={lilkaAppUrl}>Abrir Lilka <ArrowRight size={18} /></a></div></section>;
}

function Footer() {
  return <footer className="footer"><div className="page-width footer-inner"><a className="brand" href="#inicio"><span className="brand-mark">L</span><span>Lilka</span></a><p>Workspace de IA para projetos reais.</p><span>Projetos, agentes e memória no mesmo lugar.</span></div></footer>;
}
