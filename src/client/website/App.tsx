import { ArrowRight, Bot, Check, Code2, FolderKanban, GitBranch, Network, Play, Settings2, Sparkles, Store } from 'lucide-react';
import { getWebsiteConfig } from './config';

const officialLogo = '/images/lilka-logo.png';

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
          <img className="brand-mark" src={officialLogo} alt="" />
          <span>Lilka</span>
        </a>
        <div className="nav-links">
          <a href="#harness">Harness</a>
          <a href="#workshop">Workshop</a>
          <a href="#marketplace">Marketplace</a>
          <a href="#projetos">Projetos</a>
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
        <h1>O harness da sua equipe não precisa viver espalhado em repositórios.</h1>
        <p className="hero-lede">
          Lilka torna o harness um recurso claro do projeto: agentes, agências, loops, pipelines, memória e permissões ficam reunidos, compartilháveis e
          visíveis para toda a equipe.
        </p>
        <div className="hero-actions">
          <a className="button" href={lilkaAppUrl}>
            Abrir o Harness <ArrowRight size={18} />
          </a>
          <a className="text-link" href="#workshop">
            Ver agentes e agências <ArrowRight size={16} />
          </a>
        </div>
        <div className="hero-proof">
          <span>
            <Check size={15} /> Controle por projeto
          </span>
          <span>
            <Check size={15} /> Loops e pipelines explícitos
          </span>
          <span>
            <Check size={15} /> Recursos compartilhados
          </span>
        </div>
      </div>
      <ScreenshotFrame src="/images/lilka-harness.png" alt="Harness do Lilka mostrando os recursos vinculados a um projeto" priority />
    </section>
  );
}

function ScreenshotFrame({ src, alt, priority = false }: { src: string; alt: string; priority?: boolean }) {
  return (
    <figure className={`screenshot-frame ${priority ? 'screenshot-frame-hero' : ''}`}>
      <img src={src} alt={alt} />
      <figcaption>Captura do Lilka em execução local</figcaption>
    </figure>
  );
}

function Workspace() {
  return (
    <section id="harness" className="section workspace-section">
      <div className="page-width split-intro">
        <div>
          <p className="eyebrow">O harness é um recurso do projeto</p>
          <h2>Defina uma vez. Compartilhe com quem trabalha no projeto.</h2>
        </div>
        <p>
          Em vez de manter instruções e automações em repositórios separados, o Harness liga agentes, agências, conversas, memória, gravações e triggers ao
          mesmo projeto. Cada vínculo fica explícito, revisável e disponível para a equipe.
        </p>
      </div>
      <div id="projetos" className="page-width workspace-layout">
        <div className="workspace-index">
          <div>
            <FolderKanban size={21} />
            <h3>Escopo compartilhado</h3>
            <p>O projeto define onde cada agente e agência pode operar.</p>
          </div>
          <div>
            <Code2 size={21} />
            <h3>Ferramentas no lugar certo</h3>
            <p>Código, arquivos, conversas e recursos vinculados sob a mesma fronteira.</p>
          </div>
          <div>
            <GitBranch size={21} />
            <h3>Operação rastreável</h3>
            <p>Triggers, tarefas e execuções continuam próximos do contexto que os gerou.</p>
          </div>
        </div>
        <ScreenshotFrame src="/images/lilka-projects.png" alt="Lista de projetos na tela inicial do Lilka" />
      </div>
    </section>
  );
}

function Execution() {
  return (
    <section id="execucao" className="section execution-section">
      <div className="page-width execution-layout">
        <div className="execution-copy">
          <p className="eyebrow">Uma montagem que a equipe entende</p>
          <h2>Crie a peça, organize o loop e escolha onde ele roda.</h2>
          <p>
            No Lilka, o agente tem capacidades e limites claros. A agência organiza responsáveis e etapas. O Harness leva essa composição para dentro do projeto
            que a equipe compartilha.
          </p>
          <a className="text-link" href="#workshop">
            Explorar o Workshop <ArrowRight size={16} />
          </a>
        </div>
        <div className="execution-flow">
          <div className="flow-step">
            <span>01</span>
            <Bot size={22} />
            <div>
              <h3>Agente</h3>
              <p>Modelo, ferramentas, skills e permissões sob controle.</p>
            </div>
          </div>
          <div className="flow-connector" />
          <div className="flow-step">
            <span>02</span>
            <Network size={22} />
            <div>
              <h3>Agência</h3>
              <p>Etapas, responsáveis e histórico de execução em um loop.</p>
            </div>
          </div>
          <div className="flow-connector" />
          <div className="flow-step">
            <span>03</span>
            <Play size={22} />
            <div>
              <h3>Harness</h3>
              <p>Vínculos compartilhados, triggers e operação por projeto.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Memory() {
  return (
    <section id="workshop" className="section memory-section">
      <div className="page-width workshop-heading">
        <p className="eyebrow">Workshop</p>
        <h2>Crie os componentes do seu harness sem esconder as regras.</h2>
        <p>O Workshop separa o que cada agente pode fazer da forma como as agências combinam esses agentes em loops e pipelines.</p>
      </div>
      <div className="page-width workshop-grid">
        <article className="workshop-screen">
          <ScreenshotFrame src="/images/lilka-agents.png" alt="Workshop do Lilka para configurar um agente" />
          <div>
            <Bot size={19} />
            <h3>Agentes</h3>
            <p>Defina identidade, modelo, ferramentas, skills, permissões e capacidades. O uso do agente por outras agências permanece visível.</p>
          </div>
        </article>
        <article className="workshop-screen">
          <ScreenshotFrame src="/images/lilka-agencies.png" alt="Workshop do Lilka mostrando o Kanban de uma agência" />
          <div>
            <Network size={19} />
            <h3>Agências e pipelines</h3>
            <p>Monte etapas executáveis, atribua responsáveis e acompanhe cada execução, inclusive falhas e reexecuções.</p>
          </div>
        </article>
      </div>
    </section>
  );
}

function Ecosystem() {
  return (
    <section id="marketplace" className="section ecosystem-section page-width">
      <div className="marketplace-layout">
        <div className="ecosystem-head">
          <p className="eyebrow">Marketplace</p>
          <h2>Comece com o trabalho da comunidade e devolva o que sua equipe aprendeu.</h2>
          <p>
            Explore agentes, agências, skills e outros pacotes. Avalie o preview, instale no seu ambiente e publique componentes que outras pessoas possam
            adotar.
          </p>
        </div>
        <ScreenshotFrame src="/images/lilka-marketplace.png" alt="Marketplace do Lilka com pacotes para avaliar e instalar" />
      </div>
      <div className="ecosystem-list">
        <article>
          <Store size={22} />
          <div>
            <h3>Explorar e instalar</h3>
            <p>Filtre agentes, agências e skills para trazer uma base de trabalho ao seu workspace.</p>
          </div>
          <ArrowRight size={19} />
        </article>
        <article>
          <Sparkles size={22} />
          <div>
            <h3>Publicar componentes</h3>
            <p>Compartilhe a composição que funcionou para o seu time em um pacote revisável.</p>
          </div>
          <ArrowRight size={19} />
        </article>
        <article>
          <Settings2 size={22} />
          <div>
            <h3>Executar com escolha</h3>
            <p>Configure provedores e conecte execução externa por ACP, preservando as regras do agente Lilka.</p>
          </div>
          <ArrowRight size={19} />
        </article>
      </div>
    </section>
  );
}

function Closing({ lilkaAppUrl }: { lilkaAppUrl: string }) {
  return (
    <section className="closing">
      <div className="page-width closing-inner">
        <p className="eyebrow">Uma base operacional para a equipe</p>
        <h2>Faça do seu harness um sistema compartilhado, não uma coleção de convenções soltas.</h2>
        <a className="button button-light" href={lilkaAppUrl}>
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
        <a className="brand" href="#inicio">
          <img className="brand-mark" src={officialLogo} alt="" />
          <span>Lilka</span>
        </a>
        <p>Harness compartilhado para equipes que trabalham com IA.</p>
        <span>Agentes, agências e projetos no mesmo lugar.</span>
      </div>
    </footer>
  );
}
