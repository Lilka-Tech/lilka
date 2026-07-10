import { ArrowRight, Bot, Check, Code2, FolderTree, GitBranch, Layers3, Network, RefreshCw, ScanSearch, ShieldCheck, Workflow, Wrench } from 'lucide-react';
import { getWebsiteConfig } from './config';

const officialLogo = '/images/lilka-logo.png';

export function App() {
  const { lilkaAppUrl } = getWebsiteConfig();

  return (
    <div className="site-shell">
      <Header lilkaAppUrl={lilkaAppUrl} />
      <main>
        <Hero lilkaAppUrl={lilkaAppUrl} />
        <Agents />
        <Agencies />
        <Cowork />
        <Harness />
        <Marketplace />
        <Closing lilkaAppUrl={lilkaAppUrl} />
      </main>
      <Footer />
    </div>
  );
}

function Header({ lilkaAppUrl }: { lilkaAppUrl: string }) {
  return (
    <header className="site-header">
      <nav className="page-width nav-content" aria-label="Navegacao principal">
        <a className="brand" href="#inicio" aria-label="Lilka, inicio">
          <img className="brand-mark" src={officialLogo} alt="" />
          <span>Lilka</span>
        </a>
        <div className="nav-links">
          <a href="#agentes">Agentes</a>
          <a href="#agencias">Agencias</a>
          <a href="#harness">Harness</a>
          <a href="#marketplace">Marketplace</a>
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
        <p className="eyebrow">
          <span /> Harness compartilhado para equipes
        </p>
        <h1>Crie agentes que voce consegue explicar.</h1>
        <p className="hero-lede">
          Lilka deixa cada capacidade visivel. Voce define tools, skills, MCPs, memoria e permissoes; organiza agentes em agencias; e compartilha o harness que
          faz o projeto evoluir.
        </p>
        <div className="hero-actions">
          <a className="button" href={lilkaAppUrl}>
            Abrir o Lilka <ArrowRight size={18} />
          </a>
          <a className="text-link" href="#agentes">
            Ver como funciona <ArrowRight size={16} />
          </a>
        </div>
        <div className="hero-proof">
          <span>
            <Check size={15} /> Capacidades explicitas
          </span>
          <span>
            <Check size={15} /> Execucao observavel
          </span>
          <span>
            <Check size={15} /> Contexto compartilhado
          </span>
        </div>
      </div>
      <div className="hero-visual">
        <div className="hero-flow">
          <FlowNode index="01" icon={<Bot size={19} />} title="Agente" detail="tools, skills, MCPs" />
          <FlowConnector />
          <FlowNode index="02" icon={<Workflow size={19} />} title="Agencia" detail="loops, gates, retries" />
          <FlowConnector />
          <FlowNode index="03" icon={<Layers3 size={19} />} title="Harness" detail="memoria e equipe" />
        </div>
        <ScreenshotFrame src="/images/lilka-agents.png" alt="Tela real do Workshop do Lilka para configurar um agente" priority />
      </div>
    </section>
  );
}

function FlowNode({ index, icon, title, detail }: { index: string; icon: React.ReactNode; title: string; detail: string }) {
  return (
    <div className="flow-node">
      <span>{index}</span>
      <i>{icon}</i>
      <div>
        <strong>{title}</strong>
        <small>{detail}</small>
      </div>
    </div>
  );
}

function FlowConnector() {
  return (
    <div className="flow-connector" aria-hidden="true">
      <span />
    </div>
  );
}

function ScreenshotFrame({ src, alt, priority = false }: { src: string; alt: string; priority?: boolean }) {
  return (
    <figure className={`screenshot-frame${priority ? ' screenshot-frame-hero' : ''}`}>
      <img src={src} alt={alt} />
      <figcaption>Captura real do Lilka em execucao local</figcaption>
    </figure>
  );
}

function Agents() {
  return (
    <section id="agentes" className="section agents-section">
      <div className="page-width section-intro">
        <div>
          <p className="eyebrow">01. Agentes</p>
          <h2>Monte a capacidade antes de delegar o trabalho.</h2>
        </div>
        <p>Um agente Lilka nao e uma caixa-preta. Seu modelo, instrucoes e o acesso a cada tool, skill, MCP e memoria ficam declarados no mesmo lugar.</p>
      </div>
      <div className="page-width agents-layout">
        <ScreenshotFrame src="/images/lilka-agents.png" alt="Configuracao de agentes no Workshop do Lilka" />
        <div className="capability-list">
          <Capability
            icon={<Wrench size={18} />}
            title="Tools no momento certo"
            text="Disponibilize somente as acoes que o agente precisa para cumprir sua parte do trabalho."
          />
          <Capability
            icon={<ScanSearch size={18} />}
            title="Skills e MCPs gerenciaveis"
            text="Conecte conhecimento e integracoes de forma visivel, revisavel e reaproveitavel."
          />
          <Capability
            icon={<ShieldCheck size={18} />}
            title="Permissoes sem ambiguidade"
            text="Deixe claro o que o agente le, escreve, executa e compartilha em cada projeto."
          />
          <Capability
            icon={<GitBranch size={18} />}
            title="Uso rastreavel"
            text="Veja onde o agente entra, quais agencias dependem dele e como ele esta sendo executado."
          />
        </div>
      </div>
    </section>
  );
}

function Capability({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <article className="capability">
      <i>{icon}</i>
      <div>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
    </article>
  );
}

function Agencies() {
  return (
    <section id="agencias" className="section agencies-section">
      <div className="page-width agencies-layout">
        <div className="agencies-copy">
          <p className="eyebrow">02. Agencias</p>
          <h2>Transforme agentes em uma operacao que continua sem voce.</h2>
          <p>Uma agencia estrutura a pipeline: decide quem faz cada etapa, como a qualidade e verificada e quando o fluxo precisa tentar de novo.</p>
          <div className="agency-features">
            <span>
              <RefreshCw size={16} /> Loops e retries
            </span>
            <span>
              <ShieldCheck size={16} /> Quality gates
            </span>
            <span>
              <Network size={16} /> Subagencias
            </span>
            <span>
              <Layers3 size={16} /> Ramos paralelos
            </span>
          </div>
        </div>
        <ScreenshotFrame src="/images/lilka-agencies.png" alt="Kanban de uma agencia no Workshop do Lilka" />
      </div>
      <div className="page-width execution-line">
        <span>Contexto</span>
        <b />
        <span>Implementacao</span>
        <b />
        <span>Validacao</span>
        <b />
        <span>Entrega</span>
      </div>
    </section>
  );
}

function Cowork() {
  return (
    <section className="section cowork-section">
      <div className="page-width section-intro compact-intro">
        <div>
          <p className="eyebrow">03. Cowork</p>
          <h2>Guie a IA dentro do projeto e veja o trabalho acontecer.</h2>
        </div>
        <p>
          Cowork une explorador de arquivos, editor, visualizador e agente. O contexto nao some em uma conversa: voce acompanha as mudancas no mesmo espaco onde
          elas acontecem.
        </p>
      </div>
      <div className="page-width cowork-surface">
        <aside>
          <p>CALEUL</p>
          <strong>
            <FolderTree size={15} /> app
          </strong>
          <span>components</span>
          <span>routes</span>
          <strong>
            <Code2 size={15} /> AGENTS.md
          </strong>
          <span>package.json</span>
        </aside>
        <div className="cowork-editor">
          <div className="editor-tabs">
            <span>AGENTS.md</span>
            <span>workflow.ts</span>
          </div>
          <pre>
            <code>
              <em>const</em> agency = createAgency({'{'}
              <mark>qualityGate</mark>: validateChange, retry: {'{'} maxAttempts: 2 {'}'}, agents: [planner, builder, reviewer]
              {'}'});
            </code>
          </pre>
          <div className="editor-status">
            main <span>TypeScript</span>
            <span>UTF-8</span>
          </div>
        </div>
        <aside className="cowork-agent">
          <div>
            <i>
              <Bot size={16} />
            </i>
            <strong>Build Agent</strong>
            <small>Executando</small>
          </div>
          <p>Analisei o escopo e atualizei o fluxo. A validacao esta pronta para rodar.</p>
          <span className="agent-action">
            <Check size={14} /> 3 arquivos alterados
          </span>
          <span className="agent-action">
            <Check size={14} /> quality gate pendente
          </span>
        </aside>
      </div>
    </section>
  );
}

function Harness() {
  return (
    <section id="harness" className="section harness-section">
      <div className="page-width harness-layout">
        <ScreenshotFrame src="/images/lilka-harness.png" alt="Tela real do Harness de um projeto no Lilka" />
        <div>
          <p className="eyebrow">04. Harness do projeto</p>
          <h2>O que sua equipe aprende deixa de morar em repositorios isolados.</h2>
          <p>O Harness conecta os recursos que importam ao projeto: agentes, agencias, chats, memorias de projeto com MemPalace, gravacoes e gatilhos.</p>
          <ul className="harness-list">
            <li>
              <Check size={17} /> Um escopo claro para cada projeto
            </li>
            <li>
              <Check size={17} /> Memoria de equipe injetada no contexto certo
            </li>
            <li>
              <Check size={17} /> Componentes que evoluem junto com o trabalho
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}

function Marketplace() {
  return (
    <section id="marketplace" className="section marketplace-section">
      <div className="page-width marketplace-layout">
        <div>
          <p className="eyebrow">05. Marketplace</p>
          <h2>Explore o harness que outras pessoas ja colocaram para funcionar.</h2>
          <p>
            Encontre agentes, agencias e skills para partir de uma base concreta. Instale, adapte ao seu projeto e compartilhe de volta o que sua equipe
            aprendeu.
          </p>
          <a className="text-link" href="#inicio">
            Voltar ao inicio <ArrowRight size={16} />
          </a>
        </div>
        <ScreenshotFrame src="/images/lilka-marketplace.png" alt="Marketplace real do Lilka" />
      </div>
    </section>
  );
}

function Closing({ lilkaAppUrl }: { lilkaAppUrl: string }) {
  return (
    <section className="closing">
      <div className="page-width closing-inner">
        <img src={officialLogo} alt="" />
        <p className="eyebrow">Lilka para equipes que constroem com IA</p>
        <h2>Um harness explicito para agentes que realmente trabalham no seu projeto.</h2>
        <a className="button" href={lilkaAppUrl}>
          Abrir Lilka <ArrowRight size={18} />
        </a>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <div className="page-width footer-inner">
        <div className="brand">
          <img className="brand-mark" src={officialLogo} alt="" />
          <span>Lilka</span>
        </div>
        <p>Agentes, agencias e harness compartilhado.</p>
        <span>Feito para trabalho real.</span>
      </div>
    </footer>
  );
}
