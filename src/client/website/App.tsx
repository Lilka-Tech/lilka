import {
  ArrowRight,
  Bot,
  Check,
  Cloud,
  Code2,
  Download,
  FolderTree,
  GitBranch,
  Layers3,
  LockKeyhole,
  Network,
  RefreshCw,
  ScanSearch,
  ShieldCheck,
  Workflow,
  Wrench,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { getWebsiteConfig } from './config';

const officialLogo = '/images/lilka-logo.png';
const legalVersion = '27 de agosto de 2026';

export function App() {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  const { lilkaDownloadUrl, lilkaWindowsDownloadUrl } = getWebsiteConfig();
  const downloads = { mac: lilkaDownloadUrl, windows: lilkaWindowsDownloadUrl };
  if (path === '/privacy') return <LegalPage kind="privacy" />;
  if (path === '/retention') return <LegalPage kind="retention" />;
  if (path === '/terms') return <LegalPage kind="terms" />;
  return (
    <div className="site-shell">
      <Header />
      <main>
        <Hero downloads={downloads} />
        <ProductOverview />
        <Agents />
        <Agencies />
        <Cowork />
        <Harness />
        <Marketplace />
        <Pricing downloads={downloads} />
        <Trust />
        <Closing downloads={downloads} />
      </main>
      <Footer />
    </div>
  );
}

type DownloadLinks = { mac: string; windows: string };

function Header() {
  return (
    <header className="site-header">
      <nav className="page-width nav-content" aria-label="Navegação principal">
        <a className="brand" href="/#inicio" aria-label="Lilka, início">
          <img className="brand-mark" src={officialLogo} alt="" />
          <span>Lilka</span>
        </a>
        <div className="nav-links">
          <a href="#produto">Produto</a>
          <a href="#agencias">Agências</a>
          <a href="#marketplace">Marketplace</a>
          <a href="#planos">Planos</a>
        </div>
        <a className="button button-small" href="#download">
          <Download size={16} /> Baixar Lilka
        </a>
      </nav>
    </header>
  );
}

function Hero({ downloads }: { downloads: DownloadLinks }) {
  return (
    <section id="inicio" className="hero page-width">
      <div className="hero-copy">
        <p className="eyebrow">
          <span /> O workspace para construir com agentes
        </p>
        <h1>Agentes de IA que trabalham dentro do seu projeto.</h1>
        <p className="hero-lede">
          Crie agentes, combine-os em agências e acompanhe cada etapa. Tools, skills, MCPs, memória e permissões permanecem explícitos — do primeiro prompt à
          entrega.
        </p>
        <div id="download" className="hero-actions download-actions">
          <a className="button" href={downloads.mac}>
            <Download size={18} /> macOS — Apple Silicon
          </a>
          <a className="button button-secondary" href={downloads.windows}>
            <Download size={18} /> Windows — 64 bits
          </a>
          <a className="text-link" href="#produto">
            Conhecer o produto <ArrowRight size={16} />
          </a>
        </div>
        <p className="download-note">Beta gratuito para macOS Apple Silicon e Windows 10/11 de 64 bits</p>
        <div className="hero-proof">
          <span>
            <Check size={15} /> Execução observável
          </span>
          <span>
            <Check size={15} /> Contexto por projeto
          </span>
          <span>
            <Check size={15} /> Controle local
          </span>
        </div>
      </div>
      <div className="hero-visual">
        <div className="hero-flow">
          <FlowNode index="01" icon={<Bot size={19} />} title="Agente" detail="tools, skills, MCPs" />
          <FlowConnector />
          <FlowNode index="02" icon={<Workflow size={19} />} title="Agência" detail="gates, loops, retries" />
          <FlowConnector />
          <FlowNode index="03" icon={<Layers3 size={19} />} title="Harness" detail="memória e equipe" />
        </div>
        <ScreenshotFrame src="/images/lilka-agents.png" alt="Workshop do Lilka configurando um agente" priority />
      </div>
    </section>
  );
}

function ProductOverview() {
  return (
    <section id="produto" className="product-strip">
      <div className="page-width product-grid">
        <ProductCard icon={<Bot />} title="Agentes" text="Defina instruções, modelo, tools, skills e memória em um contrato visível." />
        <ProductCard icon={<Workflow />} title="Agências" text="Distribua etapas, quality gates e retries entre agentes especializados." />
        <ProductCard icon={<Code2 />} title="Cowork" text="Trabalhe com arquivos, código, chat e execução dentro do mesmo projeto." />
        <ProductCard icon={<Cloud />} title="Cloud" text="Prepare deployments e webhooks; execução cloud está entrando em beta privado." badge="Em breve" />
      </div>
    </section>
  );
}

function ProductCard({ icon, title, text, badge }: { icon: ReactNode; title: string; text: string; badge?: string }) {
  return (
    <article className="product-card">
      <i>{icon}</i>
      <div>
        <h3>
          {title}
          {badge && <span className="status-badge">{badge}</span>}
        </h3>
        <p>{text}</p>
      </div>
    </article>
  );
}

function FlowNode({ index, icon, title, detail }: { index: string; icon: ReactNode; title: string; detail: string }) {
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
      <figcaption>Interface real do Lilka Desktop</figcaption>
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
        <p>O agente Lilka não é uma caixa-preta. Modelo, instruções e acesso a cada tool, skill, MCP e memória ficam declarados no mesmo lugar.</p>
      </div>
      <div className="page-width agents-layout">
        <ScreenshotFrame src="/images/lilka-agents.png" alt="Configuração de agentes no Workshop do Lilka" />
        <div className="capability-list">
          <Capability icon={<Wrench size={18} />} title="Tools no momento certo" text="Disponibilize somente as ações necessárias para cada trabalho." />
          <Capability
            icon={<ScanSearch size={18} />}
            title="Skills e MCPs gerenciáveis"
            text="Conecte conhecimento e integrações de forma revisável e reaproveitável."
          />
          <Capability icon={<ShieldCheck size={18} />} title="Permissões explícitas" text="Veja o que o agente lê, escreve, executa e compartilha." />
          <Capability icon={<GitBranch size={18} />} title="Uso rastreável" text="Acompanhe dependências e execuções sem perder a origem da mudança." />
        </div>
      </div>
    </section>
  );
}

function Capability({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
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
          <p className="eyebrow">02. Agências</p>
          <h2>Transforme agentes em uma operação coordenada.</h2>
          <p>Uma agência define quem faz cada etapa, como a qualidade é verificada e quando o fluxo deve tentar novamente.</p>
          <div className="agency-features">
            <span>
              <RefreshCw size={16} /> Loops e retries
            </span>
            <span>
              <ShieldCheck size={16} /> Quality gates
            </span>
            <span>
              <Network size={16} /> Subagências
            </span>
            <span>
              <Layers3 size={16} /> Ramos paralelos
            </span>
          </div>
        </div>
        <ScreenshotFrame src="/images/lilka-agencies.png" alt="Kanban de uma agência no Lilka" />
      </div>
      <div className="page-width execution-line">
        <span>Contexto</span>
        <b />
        <span>Implementação</span>
        <b />
        <span>Validação</span>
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
        <p>Cowork reúne arquivos, editor, visualizador e agente. O contexto acompanha as mudanças no mesmo espaço onde elas acontecem.</p>
      </div>
      <div className="page-width cowork-surface">
        <aside>
          <p>PROJETO</p>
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
              <mark>qualityGate</mark>: validateChange, retry: {'{'} maxAttempts: 2 {'}'}, agents: [planner, builder, reviewer]{'}'});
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
          <p>Analisei o escopo e atualizei o fluxo. A validação está pronta.</p>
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
        <ScreenshotFrame src="/images/lilka-harness.png" alt="Harness de projeto no Lilka" />
        <div>
          <p className="eyebrow">04. Harness do projeto</p>
          <h2>O aprendizado da equipe permanece com o projeto.</h2>
          <p>O Harness conecta agentes, agências, chats, memória, gravações e gatilhos ao contexto certo.</p>
          <ul className="harness-list">
            <li>
              <Check size={17} /> Escopo claro para cada projeto
            </li>
            <li>
              <Check size={17} /> Memória injetada no contexto correto
            </li>
            <li>
              <Check size={17} /> Componentes que evoluem com o trabalho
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
          <h2>Comece com agentes, agências e skills que já funcionam.</h2>
          <p>Instale pacotes gratuitos, adapte-os ao projeto e publique seu próprio trabalho. Pacotes pagos e remuneração de criadores estão em preparação.</p>
          <span className="coming-line">Marketplace pago · em breve</span>
        </div>
        <ScreenshotFrame src="/images/lilka-marketplace.png" alt="Marketplace do Lilka" />
      </div>
    </section>
  );
}

const plans = [
  {
    name: 'Local',
    price: 'Grátis',
    description: 'Para construir e executar no seu próprio computador.',
    features: ['Agentes e agências locais', 'Projetos, Cowork e Harness', 'Marketplace gratuito', 'Suas próprias chaves de IA'],
    cta: 'Baixar agora',
    active: true,
  },
  {
    name: 'Cloud Pro',
    price: 'R$ 149/mês',
    description: 'Para executar automações confiáveis na nuvem Lilka.',
    features: ['Tudo do plano Local', 'Deployments cloud', 'Webhooks por tenant', 'Runs, logs e artefatos'],
    cta: 'Em breve',
    active: false,
  },
  {
    name: 'Teams',
    price: 'Sob consulta',
    description: 'Para equipes que precisam de governança e suporte.',
    features: ['Tudo do Cloud Pro', 'Organizações e RBAC', 'Retenção configurável', 'Onboarding e suporte'],
    cta: 'Beta privado',
    active: false,
  },
];

function Pricing({ downloads }: { downloads: DownloadLinks }) {
  return (
    <section id="planos" className="section pricing-section">
      <div className="page-width pricing-heading">
        <p className="eyebrow">Planos</p>
        <h2>Comece local. Leve para a nuvem quando estiver pronto.</h2>
        <p>A compra ainda não está habilitada. Preços e limites cloud poderão mudar antes do lançamento comercial.</p>
      </div>
      <div className="page-width pricing-grid">
        {plans.map((plan) => (
          <article className={`price-card${plan.name === 'Cloud Pro' ? ' featured' : ''}`} key={plan.name}>
            <div>
              <span className="plan-name">{plan.name}</span>
              {plan.name === 'Cloud Pro' && <span className="status-badge">Planejado</span>}
            </div>
            <strong className="price">{plan.price}</strong>
            <p>{plan.description}</p>
            <ul>
              {plan.features.map((feature) => (
                <li key={feature}>
                  <Check size={15} /> {feature}
                </li>
              ))}
            </ul>
            {plan.active ? (
              <div className="download-buttons">
                <a className="button" href={downloads.mac}>
                  <Download size={16} /> macOS
                </a>
                <a className="button button-secondary" href={downloads.windows}>
                  <Download size={16} /> Windows
                </a>
              </div>
            ) : (
              <button type="button" className="button button-muted" disabled>
                {plan.cta}
              </button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function Trust() {
  return (
    <section className="trust-section">
      <div className="page-width trust-grid">
        <div>
          <p className="eyebrow">Confiança e transparência</p>
          <h2>Controle antes da escala.</h2>
          <p>
            Execução cloud pública de código não confiável continuará bloqueada até existir isolamento aprovado. No beta, somente workloads confiáveis e
            autorizados poderão executar.
          </p>
        </div>
        <div className="trust-links">
          <a href="/privacy">
            <LockKeyhole size={18} />
            <span>
              <strong>Privacidade</strong>
              <small>Como tratamos dados e telemetria</small>
            </span>
            <ArrowRight size={17} />
          </a>
          <a href="/retention">
            <RefreshCw size={18} />
            <span>
              <strong>Retenção de dados</strong>
              <small>Prazos, exportação e exclusão</small>
            </span>
            <ArrowRight size={17} />
          </a>
          <a href="/terms">
            <ShieldCheck size={18} />
            <span>
              <strong>Termos de uso</strong>
              <small>Regras do Desktop, Cloud e Marketplace</small>
            </span>
            <ArrowRight size={17} />
          </a>
        </div>
      </div>
    </section>
  );
}

function Closing({ downloads }: { downloads: DownloadLinks }) {
  return (
    <section className="closing">
      <div className="page-width closing-inner">
        <img src={officialLogo} alt="" />
        <p className="eyebrow">Lilka para equipes que constroem com IA</p>
        <h2>Construa localmente hoje. Prepare sua operação para a nuvem.</h2>
        <div className="download-buttons">
          <a className="button" href={downloads.mac}>
            <Download size={18} /> Baixar para macOS
          </a>
          <a className="button button-secondary" href={downloads.windows}>
            <Download size={18} /> Baixar para Windows
          </a>
        </div>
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
        <div className="footer-links">
          <a href="/privacy">Privacidade</a>
          <a href="/retention">Retenção</a>
          <a href="/terms">Termos</a>
        </div>
        <span>© 2026 Lilka</span>
      </div>
    </footer>
  );
}

type LegalKind = 'privacy' | 'retention' | 'terms';
const legalContent: Record<LegalKind, { eyebrow: string; title: string; intro: string; sections: Array<{ title: string; body: ReactNode }> }> = {
  privacy: {
    eyebrow: 'Política de privacidade',
    title: 'Privacidade no Lilka',
    intro: 'Esta política explica quais dados o Lilka trata, para quais finalidades e quais controles oferecemos.',
    sections: [
      {
        title: '1. Escopo',
        body: (
          <p>
            Aplica-se ao site, Lilka Desktop, serviços cloud, webhooks e marketplace. Integrações de terceiros também seguem as políticas dos respectivos
            provedores.
          </p>
        ),
      },
      {
        title: '2. Dados tratados',
        body: (
          <>
            <p>
              Podemos tratar dados de conta e organização, configurações de agentes, metadados de projetos, eventos de execução, logs técnicos, uso, cobrança e
              suporte.
            </p>
            <p>
              Prompts, entradas, artefatos e credenciais BYOK são tratados apenas conforme necessário para executar a funcionalidade solicitada. Segredos não
              devem ser gravados em logs.
            </p>
          </>
        ),
      },
      {
        title: '3. Finalidades',
        body: (
          <p>
            Usamos os dados para autenticar usuários, executar e proteger o serviço, medir quotas, processar pagamentos, diagnosticar falhas, prevenir abuso,
            prestar suporte e cumprir obrigações legais.
          </p>
        ),
      },
      {
        title: '4. Compartilhamento',
        body: (
          <p>
            Dados podem ser enviados a provedores escolhidos pelo usuário e a fornecedores essenciais de infraestrutura, armazenamento, observabilidade e
            pagamentos. Não vendemos dados pessoais.
          </p>
        ),
      },
      {
        title: '5. Segurança',
        body: (
          <p>
            Aplicamos segregação por tenant, acesso mínimo, criptografia de segredos, trilhas de auditoria e controles de rede. O usuário continua responsável
            pelas permissões concedidas aos seus agentes e integrações.
          </p>
        ),
      },
      {
        title: '6. Direitos e contato',
        body: (
          <p>
            Você pode solicitar acesso, correção, exportação ou exclusão conforme a legislação aplicável. Envie a solicitação para{' '}
            <a href="mailto:contato@lilka.tech">contato@lilka.tech</a>.
          </p>
        ),
      },
    ],
  },
  retention: {
    eyebrow: 'Política de retenção',
    title: 'Retenção e exclusão de dados',
    intro: 'Mantemos dados pelo tempo necessário para operar o produto, cumprir contratos e atender obrigações legais.',
    sections: [
      {
        title: '1. Dados locais',
        body: (
          <p>
            Projetos e configurações armazenados apenas no Lilka Desktop permanecem no dispositivo e são controlados pelo usuário. A remoção do aplicativo não
            garante a remoção automática das pastas de projeto.
          </p>
        ),
      },
      {
        title: '2. Dados cloud',
        body: (
          <p>
            Runs, eventos, logs e artefatos seguem o prazo configurado pelo plano e pelo tenant. Durante o beta, o prazo padrão pretendido é de até 30 dias para
            logs e artefatos operacionais, salvo obrigação legal ou configuração diferente.
          </p>
        ),
      },
      {
        title: '3. Conta, cobrança e auditoria',
        body: (
          <p>
            Registros financeiros, antifraude, consentimento e auditoria podem permanecer por períodos maiores para cumprimento legal, defesa de direitos e
            integridade contábil.
          </p>
        ),
      },
      {
        title: '4. Exclusão e legal hold',
        body: (
          <p>
            Solicitações de exclusão entram em fluxo verificável. Uma retenção legal pode suspender temporariamente a eliminação de registros específicos.
            Backups expiram conforme seu ciclo próprio.
          </p>
        ),
      },
      {
        title: '5. Exportação',
        body: (
          <p>
            Antes de excluir um tenant, o responsável deve exportar os dados que deseja preservar. Solicitações podem ser enviadas para{' '}
            <a href="mailto:contato@lilka.tech">contato@lilka.tech</a>.
          </p>
        ),
      },
    ],
  },
  terms: {
    eyebrow: 'Termos de uso',
    title: 'Termos do Lilka',
    intro: 'Ao usar o Lilka, você concorda com estes termos. Durante o beta, recursos, limites e preços podem mudar antes do lançamento comercial.',
    sections: [
      {
        title: '1. Conta e autorização',
        body: (
          <p>
            Você deve fornecer informações corretas, proteger suas credenciais e usar somente projetos, dados, sistemas e integrações para os quais possui
            autorização.
          </p>
        ),
      },
      {
        title: '2. Agentes e resultados',
        body: (
          <p>
            Agentes podem produzir resultados incorretos ou executar ações indesejadas. Você é responsável por revisar permissões, saídas e ações de impacto
            antes de utilizá-las em produção.
          </p>
        ),
      },
      {
        title: '3. Uso aceitável',
        body: (
          <p>
            É proibido usar o Lilka para invasão, malware, fraude, violação de direitos, coleta indevida de dados, evasão de controles ou atividade ilegal.
            Podemos suspender workloads que representem risco.
          </p>
        ),
      },
      {
        title: '4. Cloud e BYOK',
        body: (
          <p>
            O uso cloud depende do plano, quotas e disponibilidade. Chaves de provedores de IA pertencem ao usuário; custos desses provedores não estão
            incluídos, salvo indicação expressa.
          </p>
        ),
      },
      {
        title: '5. Marketplace',
        body: (
          <p>
            Criadores devem possuir direitos sobre o que publicam. Licença do pacote, assinatura cloud e taxas de marketplace são independentes. Compras pagas e
            payouts ainda não estão disponíveis nesta versão.
          </p>
        ),
      },
      {
        title: '6. Licença do software',
        body: (
          <p>
            O código-fonte do Lilka é disponibilizado sob a Elastic License 2.0. É permitido usar, copiar, modificar e redistribuir o software conforme essa
            licença, mas não oferecer o Lilka ou uma versão modificada como serviço hospedado ou gerenciado que exponha a terceiros parte substancial de suas
            funcionalidades. O nome e a marca Lilka não são licenciados com o código.
          </p>
        ),
      },
      {
        title: '7. Disponibilidade',
        body: (
          <p>
            O beta é fornecido para avaliação, sem garantia de disponibilidade contínua. Na extensão permitida por lei, a responsabilidade do Lilka fica
            limitada aos valores pagos pelo serviço no período aplicável.
          </p>
        ),
      },
      {
        title: '8. Alterações e contato',
        body: (
          <p>
            Podemos atualizar estes termos com aviso e nova data de vigência. Dúvidas podem ser enviadas para{' '}
            <a href="mailto:contato@lilka.tech">contato@lilka.tech</a>.
          </p>
        ),
      },
    ],
  },
};

function LegalPage({ kind }: { kind: LegalKind }) {
  const document = legalContent[kind];
  return (
    <div className="legal-shell">
      <header className="legal-header">
        <a className="brand" href="/">
          <img className="brand-mark" src={officialLogo} alt="" />
          <span>Lilka</span>
        </a>
        <a className="text-link" href="/">
          Voltar ao site <ArrowRight size={16} />
        </a>
      </header>
      <main className="legal-main">
        <p className="eyebrow">{document.eyebrow}</p>
        <h1>{document.title}</h1>
        <p className="legal-intro">{document.intro}</p>
        <p className="legal-date">Versão inicial · vigente a partir de {legalVersion}</p>
        <aside>Este documento é uma versão pública inicial do beta e será revisado antes do lançamento comercial e da expansão regional.</aside>
        {document.sections.map((section) => (
          <section key={section.title}>
            <h2>{section.title}</h2>
            {section.body}
          </section>
        ))}
      </main>
      <Footer />
    </div>
  );
}
