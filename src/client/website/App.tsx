import officialLogo from '@brand/logo-mark.jpeg';
import officialWordmark from '@brand/logo-wordmark.jpeg';
import {
  ArrowRight,
  Bot,
  BrainCircuit,
  Check,
  Cloud,
  Database,
  Download,
  Eye,
  FileText,
  GitBranch,
  Layers3,
  LockKeyhole,
  Mail,
  Plug,
  RefreshCw,
  ScanSearch,
  ShieldCheck,
  TerminalSquare,
  Workflow,
  Wrench,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { getWebsiteConfig } from './config';

const legalVersion = '27 de agosto de 2026';
const githubRepositoryUrl = 'https://github.com/Lilka-Tech/lilka';
const documentationUrl = 'https://github.com/Lilka-Tech/lilka#readme';
const cloudProContactUrl = 'mailto:contact@lilka.tech?subject=Lilka%20Cloud%20Pro';
const teamsContactUrl = 'mailto:contact@lilka.tech?subject=Lilka%20for%20Teams';

export function App() {
  const path = (typeof window === 'undefined' ? '/' : window.location.pathname).replace(/\/$/, '') || '/';
  const { lilkaDownloadUrl, lilkaWindowsDownloadUrl } = getWebsiteConfig();
  const downloads = { mac: lilkaDownloadUrl, windows: lilkaWindowsDownloadUrl };
  if (path === '/privacy') return <LegalPage kind="privacy" />;
  if (path === '/retention') return <LegalPage kind="retention" />;
  if (path === '/terms') return <LegalPage kind="terms" />;
  return (
    <div className="site-shell">
      <Header downloads={downloads} />
      <main>
        <Hero downloads={downloads} />
        <DemoTour />
        <ProductOverview />
        <Agents />
        <AgentInputs />
        <Agencies />
        <Cowork />
        <Harness />
        <Marketplace />
        <WhyLilka />
        <Pricing downloads={downloads} />
        <Faq />
        <Trust />
        <Closing downloads={downloads} />
      </main>
      <Footer />
    </div>
  );
}

type DownloadLinks = { mac: string; windows: string };

function Header({ downloads }: { downloads: DownloadLinks }) {
  return (
    <header className="site-header">
      <nav className="page-width nav-content" aria-label="Main navigation">
        <a className="brand" href="/#inicio" aria-label="Lilka, home">
          <img className="brand-wordmark" src={officialWordmark} alt="Lilka" />
        </a>
        <div className="nav-links">
          <a href="#product">Product</a>
          <a href="#agencies">Agencies</a>
          <a href="#marketplace">Marketplace</a>
          <a href="#pricing">Pricing</a>
          <a href={documentationUrl} target="_blank" rel="noreferrer">
            Documentation
          </a>
          <a href={githubRepositoryUrl} target="_blank" rel="noreferrer">
            GitHub
          </a>
        </div>
        <a className="button button-small" href={downloads.mac}>
          <Download size={16} /> Download macOS · Apple Silicon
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
          <span /> The source-available workspace for agentic teams
        </p>
        <h1>
          Know your agents.
          <br />
          <em>Trust their work.</em>
        </h1>
        <p className="hero-lede">
          <strong>Lilka is a source-available desktop app for building, orchestrating and sharing AI agents.</strong> Keep their tools, memory, permissions,
          project context and execution visible while they work.
        </p>
        <div id="download" className="hero-actions download-actions">
          <a className="button" href={downloads.mac}>
            <Download size={18} /> Download for macOS · Apple Silicon
          </a>
          <a className="button button-secondary" href={downloads.windows}>
            <Download size={18} /> Download for Windows
          </a>
          <a className="text-link" href="#demo">
            See how it works <ArrowRight size={16} />
          </a>
          <a className="text-link" href={githubRepositoryUrl} target="_blank" rel="noreferrer">
            <GitBranch size={16} /> View on GitHub
          </a>
        </div>
        <p className="download-note">Free beta · macOS requires Apple Silicon · Windows 10/11</p>
        <div className="hero-proof">
          <span>
            <Check size={15} /> Observable by default
          </span>
          <span>
            <Check size={15} /> Project-aware memory
          </span>
          <span>
            <Check size={15} /> Local-first control
          </span>
        </div>
      </div>
    </section>
  );
}

function DemoTour() {
  const steps = [
    {
      number: '01',
      title: 'Define the agent contract',
      text: 'Configure the model, instructions, tools, skills, memory and permissions in one inspectable place.',
      src: '/images/lilka-agents-current.png',
      alt: 'Lilka Workshop showing a real agent and its declared capabilities',
    },
    {
      number: '02',
      title: 'Orchestrate the workflow',
      text: 'Connect specialist agents with explicit steps, handoffs, retries, parallel branches and quality gates.',
      src: '/images/lilka-memory-flow-current.png',
      alt: 'A real multi-agent Memory Extraction workflow in Lilka',
    },
    {
      number: '03',
      title: 'Watch the work happen',
      text: 'Follow conversations, tool calls, files and diffs while agents work inside the project boundary.',
      src: '/images/lilka-chat-current.png',
      alt: 'A real Lilka project conversation with tool activity and file changes',
    },
  ];

  return (
    <section id="demo" className="section demo-section">
      <div className="page-width demo-heading">
        <p className="eyebrow">Real product tour</p>
        <h2>See a real agent system, end to end.</h2>
        <p>These are current Lilka Desktop screens—not concept art. Start with a visible contract, turn it into a process and inspect the resulting work.</p>
      </div>
      <div className="page-width demo-steps">
        {steps.map((step) => (
          <article className="demo-step" key={step.number}>
            <div className="demo-step-copy">
              <span>{step.number}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </div>
            <ScreenshotFrame src={step.src} alt={step.alt} caption={`${step.number} · Real Lilka Desktop interface`} />
          </article>
        ))}
      </div>
      <ul className="page-width product-proof" aria-label="Lilka product proof">
        <li>
          <Check size={15} /> Real desktop interface
        </li>
        <li>
          <Check size={15} /> Source available
        </li>
        <li>
          <Check size={15} /> Local-first workspace
        </li>
        <li>
          <a href="https://github.com/Lilka-Tech/lilka-releases/releases/latest" target="_blank" rel="noreferrer">
            <Check size={15} /> Public releases
          </a>
        </li>
      </ul>
    </section>
  );
}

function ProductOverview() {
  return (
    <section id="product" className="product-strip">
      <div className="page-width product-grid">
        <ProductCard icon={<Bot />} title="Visible agents" text="Prompts, models, tools, skills and memory — declared, not hidden." />
        <ProductCard icon={<Workflow />} title="Reliable agencies" text="Compose specialist agents with gates, loops, retries and parallel branches." />
        <ProductCard icon={<Layers3 />} title="Shared harness" text="Give your whole team the same agents, context and ways of working." />
        <ProductCard icon={<Cloud />} title="Always on" text="Run automations locally today and take trusted workloads to Lilka Cloud." badge="Beta" />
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

function ScreenshotFrame({
  src,
  alt,
  priority = false,
  caption = 'Real Lilka Desktop interface',
}: {
  src: string;
  alt: string;
  priority?: boolean;
  caption?: string;
}) {
  return (
    <figure className={`screenshot-frame${priority ? ' screenshot-frame-hero' : ''}`}>
      <img src={src} alt={alt} />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

function Agents() {
  return (
    <section id="agentes" className="section agents-section">
      <div className="page-width section-intro">
        <div>
          <p className="eyebrow">01. Inspect everything</p>
          <h2>
            No mystery agents.
            <br />
            No invisible behavior.
          </h2>
        </div>
        <p>
          Open an agent and understand exactly how it thinks and acts. Its model, instructions, tools, skills, MCPs, memory and permissions live in one
          inspectable contract.
        </p>
      </div>
      <div className="page-width wide-product-layout">
        <ScreenshotFrame src="/images/lilka-agents-current.png" alt="The current Lilka Workshop interface showing an agent and its declared capabilities" />
        <div className="capability-list">
          <Capability icon={<Wrench size={18} />} title="The right tools" text="Grant only the actions each agent needs to do its job." />
          <Capability
            icon={<ScanSearch size={18} />}
            title="Portable skills and MCPs"
            text="Package knowledge and integrations so your team can review and reuse them."
          />
          <Capability icon={<ShieldCheck size={18} />} title="Explicit permissions" text="See what each agent can read, write, execute and share." />
          <Capability icon={<GitBranch size={18} />} title="Behavior you own" text="Change the contract, not a scattered pile of personal settings." />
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

const agentInputs = [
  {
    icon: <FileText size={17} />,
    label: 'Instructions',
    value: 'The role, rules and boundaries that define how the agent should behave.',
    meta: 'Readable · editable',
  },
  {
    icon: <Wrench size={17} />,
    label: 'Tools',
    value: 'The exact actions it can call—from reading a file to running a command.',
    meta: 'Granted explicitly',
  },
  {
    icon: <BrainCircuit size={17} />,
    label: 'Skills',
    value: 'Reusable operating knowledge that tells the agent how to perform specialized work.',
    meta: 'Inspectable source',
  },
  {
    icon: <Plug size={17} />,
    label: 'MCPs',
    value: 'Connections that expose external services and their available tools.',
    meta: 'Connection visible',
  },
  {
    icon: <Database size={17} />,
    label: 'Memory',
    value: 'The relevant user, project and team context selected for this execution.',
    meta: 'Scoped · reviewable',
  },
  {
    icon: <TerminalSquare size={17} />,
    label: 'Workspace',
    value: 'The project files, runtime and permissions that bound where work can happen.',
    meta: 'Project boundary',
  },
];

function AgentInputs() {
  return (
    <section id="inside" className="section inputs-section">
      <div className="page-width inputs-layout">
        <div className="inputs-copy">
          <p className="eyebrow">Nothing up the sleeve</p>
          <h2>See what the agent sees.</h2>
          <p>
            AI agents should not feel like a sealed box. Lilka brings the execution context into the interface, so you can understand what shaped an answer
            before you trust it.
          </p>
          <div className="visibility-note">
            <Eye size={18} />
            <span>
              <strong>No “magic” system layer.</strong>
              Inspect the contract, capabilities and context as one coherent system.
            </span>
          </div>
        </div>
        <section className="agent-receipt" aria-label="The six kinds of context an agent receives">
          <div className="receipt-header">
            <h3>Agent execution context</h3>
            <span className="receipt-status">
              <i /> Ready to inspect
            </span>
          </div>
          <div className="receipt-grid">
            {agentInputs.map((input, index) => (
              <article className="receipt-item" key={input.label}>
                <div className="receipt-index">0{index + 1}</div>
                <i className="receipt-icon">{input.icon}</i>
                <div>
                  <h3>{input.label}</h3>
                  <p>{input.value}</p>
                  <span>{input.meta}</span>
                </div>
              </article>
            ))}
          </div>
          <div className="receipt-footer">
            <span>MODEL + PROVIDER</span>
            <span>PROJECT SCOPED</span>
            <span>VISIBLE BEFORE RUN</span>
          </div>
        </section>
      </div>
    </section>
  );
}

function Agencies() {
  return (
    <section id="agencies" className="section agencies-section">
      <div className="page-width section-intro memory-intro">
        <div>
          <p className="eyebrow">02. Nothing hidden</p>
          <h2>Everything configurable.</h2>
        </div>
        <p>See what becomes memory, which agent handles it, when the workflow runs and how every step is configured.</p>
      </div>
      <div className="page-width memory-proof">
        <ScreenshotFrame
          src="/images/lilka-memory-flow-current.png"
          alt="The real Memory Extraction agency flow in Lilka, from evidence selection to final notification"
          caption="01 · The complete Memory Extraction workflow"
        />
        <div className="proof-grid">
          <ScreenshotFrame
            src="/images/lilka-memory-agent-current.png"
            alt="The real read-only Memory Manager system prompt in Lilka"
            caption="02 · The Memory Manager contract"
          />
          <ScreenshotFrame
            src="/images/lilka-memory-trigger-current.png"
            alt="The real daily trigger configuration for the Memory Extraction agency"
            caption="03 · The automation that runs it"
          />
        </div>
      </div>
      <div className="page-width provocation provocation-process">
        <p className="eyebrow">Orchestration, not theater</p>
        <h3>Agents don’t need a group chat. They need a process.</h3>
        <p>Define the steps, handoffs, retries and quality gates—so autonomy produces outcomes, not coordinated slop.</p>
      </div>
    </section>
  );
}

function Cowork() {
  return (
    <section className="section cowork-section">
      <div className="page-width section-intro compact-intro">
        <div>
          <p className="eyebrow">03. Build alongside them</p>
          <h2>One project. Humans and agents in flow.</h2>
        </div>
        <p>Cowork brings files, code, previews and agent execution together. Context stays attached to the project where the work actually happens.</p>
      </div>
      <div className="page-width">
        <ScreenshotFrame src="/images/lilka-chat-current.png" alt="The current Lilka project workspace with a real conversation, tool activity and file diff" />
      </div>
    </section>
  );
}

function Harness() {
  return (
    <section id="harness" className="section harness-section">
      <div className="page-width section-intro harness-intro">
        <div>
          <p className="eyebrow">04. Share the whole system</p>
          <h2>
            Plugins are everywhere.
            <br />
            Useful systems are rare.
          </h2>
        </div>
        <p>A pile of tools is not a harness. Lilka turns agents, skills, memory and triggers into a system your team can inspect, share and actually run.</p>
      </div>
      <div className="page-width wide-product-layout">
        <ScreenshotFrame src="/images/lilka-harness-current.png" alt="The current shared Harness overview in Lilka" />
        <ul className="harness-list inline-list">
          <li>
            <Check size={17} /> One operational context per project
          </li>
          <li>
            <Check size={17} /> Team knowledge injected where it belongs
          </li>
          <li>
            <Check size={17} /> Agents and automations that improve together
          </li>
        </ul>
      </div>
    </section>
  );
}
function Marketplace() {
  return (
    <section id="marketplace" className="section marketplace-section">
      <div className="page-width section-intro marketplace-intro">
        <div>
          <p className="eyebrow">05. Start from proven systems</p>
          <h2>Install an agency. Make it yours.</h2>
          <p>Start with ready-made agents and agencies like Task Development, adapt them to your team and publish your own systems to the Marketplace.</p>
          <span className="coming-line">Creator marketplace · coming soon</span>
        </div>
        <p>Task Development is a real, installable agency with explicit planning, implementation and review stages—not a decorative template.</p>
      </div>
      <div className="page-width wide-product-layout">
        <ScreenshotFrame src="/images/lilka-marketplace-current.png" alt="Task Development selected in the current Lilka Marketplace" />
      </div>
    </section>
  );
}

const comparisonRows = [
  ['Primary workspace', 'Visual desktop workspace', 'Code and runtime libraries', 'Conversation interface'],
  ['Behavior visibility', 'Inspectable agent contracts and runs', 'Defined through application code', 'Managed by the chat provider'],
  ['Project context', 'Scoped files, code, tools and memory', 'Integrated by the development team', 'Attached or pasted per conversation'],
  ['Multi-agent reuse', 'Shareable agencies, skills and Harnesses', 'Reusable code and workflow definitions', 'Reusable prompts or assistants'],
  ['Where it runs', 'Local desktop, with optional Lilka Cloud', 'Developer-managed infrastructure', 'Provider-hosted service'],
];

function WhyLilka() {
  return (
    <section id="why-lilka" className="section comparison-section">
      <div className="page-width comparison-heading">
        <p className="eyebrow">Why Lilka</p>
        <h2>A workspace for operating agents, not just defining them.</h2>
        <p>
          Lilka complements model providers and agent frameworks by giving people one visible place to configure, run, inspect and share the complete system.
        </p>
      </div>
      <div className="page-width comparison-table-wrap">
        <table className="comparison-table">
          <thead>
            <tr>
              <th>Designed for</th>
              <th>Lilka</th>
              <th>Code-first frameworks</th>
              <th>General AI chats</th>
            </tr>
          </thead>
          <tbody>
            {comparisonRows.map(([criterion, lilka, frameworks, chats]) => (
              <tr key={criterion}>
                <th>{criterion}</th>
                <td>{lilka}</td>
                <td>{frameworks}</td>
                <td>{chats}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const plans = [
  {
    name: 'Local',
    price: 'Free',
    description: 'Build and run powerful agent systems on your own computer.',
    features: ['Local agents and agencies', 'Projects, Cowork and Harness', 'Free Marketplace', 'Bring your own AI keys'],
    cta: 'Download now',
    active: true,
  },
  {
    name: 'Cloud Pro',
    price: '$39 / month',
    description: 'Run trusted automations continuously in Lilka Cloud.',
    features: ['Everything in Local', 'Dedicated cloud workspace', 'Webhooks and schedules', 'Runs, logs and artifacts'],
    cta: 'Get Cloud Pro',
    href: cloudProContactUrl,
  },
  {
    name: 'Teams',
    price: 'Let’s talk',
    description: 'For organizations standardizing how their teams work with agents.',
    features: ['Everything in Cloud Pro', 'Organizations and governance', 'Shared Harnesses', 'Onboarding and support'],
    cta: 'Contact us',
    href: teamsContactUrl,
  },
];

function Pricing({ downloads }: { downloads: DownloadLinks }) {
  return (
    <section id="pricing" className="section pricing-section">
      <div className="page-width pricing-heading">
        <p className="eyebrow">Pricing</p>
        <h2>Start local. Scale when your team is ready.</h2>
        <p>The complete local workspace is free during beta. Cloud and organizational plans are opening gradually.</p>
      </div>
      <div className="page-width pricing-grid">
        {plans.map((plan) => (
          <article className={`price-card${plan.name === 'Cloud Pro' ? ' featured' : ''}`} key={plan.name}>
            <div>
              <span className="plan-name">{plan.name}</span>
              {plan.name === 'Cloud Pro' && <span className="status-badge">Beta</span>}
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
            {plan.name === 'Local' ? (
              <div className="download-buttons">
                <a className="button" href={downloads.mac}>
                  <Download size={16} /> macOS · Apple Silicon
                </a>
                <a className="button button-secondary" href={downloads.windows}>
                  <Download size={16} /> Windows
                </a>
              </div>
            ) : (
              <a className="button" href={plan.href}>
                <Mail size={16} />
                {plan.cta}
              </a>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

const faqs = [
  {
    question: 'Do my project data leave my machine?',
    answer:
      'Projects and configuration used only in Lilka Desktop remain under your local control. Prompts and inputs may be sent to the AI provider you choose when a model runs. Workloads deployed to Lilka Cloud follow the cloud plan, privacy policy and retention controls.',
  },
  {
    question: 'Do I need my own AI API key?',
    answer:
      'You connect the model or ACP provider you want to use. Depending on that provider, authentication may use an API key or an account connection. Provider usage is not included in Cloud Pro unless explicitly stated.',
  },
  {
    question: 'What is the difference between Local and Cloud Pro?',
    answer:
      'Local runs the complete desktop workspace on your computer. Cloud Pro adds an always-on cloud workspace for scheduled jobs, webhooks, runs, logs and artifacts while keeping the same visible agent system.',
  },
  {
    question: 'Which operating systems are supported?',
    answer: 'Published desktop builds currently support macOS on Apple Silicon and Windows 10/11. Source development is supported on macOS and Linux.',
  },
  {
    question: 'Can I inspect and change agents and workflows?',
    answer:
      'Yes. Lilka is designed around inspectable contracts: models, instructions, tools, skills, memory, permissions, triggers and workflow structure remain visible and editable.',
  },
];

function Faq() {
  return (
    <section id="faq" className="section faq-section">
      <div className="page-width faq-layout">
        <div>
          <p className="eyebrow">Frequently asked questions</p>
          <h2>Know what runs where.</h2>
          <p>Clear boundaries for local projects, model providers and cloud execution.</p>
        </div>
        <div className="faq-list">
          {faqs.map((faq) => (
            <details key={faq.question}>
              <summary>{faq.question}</summary>
              <p>{faq.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function Trust() {
  return (
    <section className="trust-section">
      <div className="page-width trust-grid">
        <div>
          <p className="eyebrow">Trust through transparency</p>
          <h2>See the system before you scale it.</h2>
          <p>
            Lilka makes agent capabilities explicit and keeps project context under your control. Cloud execution is being introduced carefully for trusted,
            authorized workloads.
          </p>
        </div>
        <div className="trust-links">
          <a href="/privacy">
            <LockKeyhole size={18} />
            <span>
              <strong>Privacy</strong>
              <small>How Lilka handles data and telemetry</small>
            </span>
            <ArrowRight size={17} />
          </a>
          <a href="/retention">
            <RefreshCw size={18} />
            <span>
              <strong>Data retention</strong>
              <small>Retention, export and deletion controls</small>
            </span>
            <ArrowRight size={17} />
          </a>
          <a href="/terms">
            <ShieldCheck size={18} />
            <span>
              <strong>Terms of use</strong>
              <small>Desktop, Cloud and Marketplace terms</small>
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
        <p className="eyebrow">Build your agentic operating system</p>
        <h2>
          More autonomy.
          <br />
          Without losing the plot.
        </h2>
        <div className="download-buttons">
          <a className="button" href={downloads.mac}>
            <Download size={18} /> Download for macOS · Apple Silicon
          </a>
          <a className="button button-secondary" href={downloads.windows}>
            <Download size={18} /> Download for Windows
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
        <div className="footer-brand">
          <div className="brand">
            <img className="brand-wordmark" src={officialWordmark} alt="Lilka" />
          </div>
          <p>The open workspace for agentic teams.</p>
        </div>
        <div className="footer-group">
          <strong>Source available</strong>
          <a href={githubRepositoryUrl} target="_blank" rel="noreferrer">
            <GitBranch size={14} /> GitHub repository
          </a>
          <a href={documentationUrl} target="_blank" rel="noreferrer">
            Documentation
          </a>
          <a href="/privacy">Privacy</a>
          <a href="/retention">Retention</a>
          <a href="/terms">Terms</a>
        </div>
        <div className="footer-group footer-contact">
          <strong>Contact</strong>
          <a href="mailto:contact@lilka.tech">
            <Mail size={14} /> contact@lilka.tech
          </a>
          <a href="mailto:support@lilka.tech">
            <Mail size={14} /> support@lilka.tech
          </a>
        </div>
        <span className="footer-copyright">© 2026 Lilka</span>
      </div>
    </footer>
  );
}

type LegalKind = 'privacy' | 'retention' | 'terms';
const legalContent: Record<
  LegalKind,
  {
    eyebrow: string;
    title: string;
    intro: string;
    sections: Array<{ title: string; body: ReactNode }>;
  }
> = {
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
