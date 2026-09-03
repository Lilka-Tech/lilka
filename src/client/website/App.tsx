import officialLogo from '@brand/logo-mark.jpeg';
import officialWordmark from '@brand/logo-wordmark.jpeg';
import {
  ArrowRight,
  BrainCircuit,
  Check,
  Download,
  Eye,
  FileText,
  GitBranch,
  History,
  Layers3,
  ListTree,
  Mail,
  Plug,
  RefreshCw,
  ScanSearch,
  ShieldCheck,
  TerminalSquare,
  Wrench,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { getWebsiteConfig } from './config';
import { LegalPage } from './LegalPage';

const githubRepositoryUrl = 'https://github.com/Lilka-Tech/lilka';
const documentationUrl = 'https://github.com/Lilka-Tech/lilka#readme';
const cloudProContactUrl = 'mailto:contact@lilka.tech?subject=Lilka%20Cloud%20Pro';
const teamsContactUrl = 'mailto:contact@lilka.tech?subject=Lilka%20for%20Teams';

export function App() {
  const location = useLocation();
  const path = location.pathname.replace(/\/$/, '') || '/';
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
        <Transformation />
        <Paradigm />
        <Agent />
        <Agency />
        <Evolution />
        <Marketplace />
        <WhyLilka />
        <Trust />
        <Pricing downloads={downloads} />
        <Faq />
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
        <a className="brand" href="/#top" aria-label="Lilka, home">
          <img className="brand-wordmark" src={officialWordmark} alt="Lilka" />
        </a>
        <div className="nav-links">
          <a href="#transformation">How it works</a>
          <a href="#agent">Agents</a>
          <a href="#agency">Agencies</a>
          <a href="#why-lilka">Why Lilka</a>
          <a href="#pricing">Pricing</a>
          <a href={githubRepositoryUrl} target="_blank" rel="noreferrer">
            GitHub
          </a>
        </div>
        <a className="button button-small" href={downloads.mac}>
          <Download size={16} /> Download
        </a>
      </nav>
    </header>
  );
}

function Hero({ downloads }: { downloads: DownloadLinks }) {
  return (
    <section id="top" className="hero page-width">
      <div className="hero-copy">
        <p className="eyebrow">
          <span /> No magic. Explicit systems.
        </p>
        <h1>
          Turn how you work
          <br />
          into <em>a system that runs.</em>
        </h1>
        <p className="hero-lede">
          <strong>An intention, a way of working, an idea of how something should be done — Lilka turns the abstract into an explicit artifact</strong> you can
          inspect, run, version, share and improve. Not another chat. A place where AI work becomes a real, refinable system.
        </p>
        <div id="download" className="hero-actions download-actions">
          <a className="button" href={downloads.mac}>
            <Download size={18} /> Download for macOS · Apple Silicon
          </a>
          <a className="button button-secondary" href={downloads.windows}>
            <Download size={18} /> Download for Windows
          </a>
          <a className="text-link" href="#transformation">
            See the transformation <ArrowRight size={16} />
          </a>
        </div>
        <p className="download-note">Free beta · macOS requires Apple Silicon · Windows 10/11 · Source available</p>
        <div className="hero-proof">
          <span>
            <Check size={15} /> Explicit, not hidden
          </span>
          <span>
            <Check size={15} /> Inspectable and reusable
          </span>
          <span>
            <Check size={15} /> Improves instead of resetting
          </span>
        </div>
      </div>
    </section>
  );
}

const transformationChain = [
  { label: 'Abstract', note: 'An intention, expertise, a way of working' },
  { label: 'Agent', note: 'Made explicit and inspectable' },
  { label: 'Capabilities', note: 'Knowledge, skills, tools' },
  { label: 'Agency', note: 'Several agents inside a process' },
  { label: 'Execution', note: 'The work actually happens' },
  { label: 'History', note: 'Every run is visible and kept' },
  { label: 'Improvement', note: 'The artifact gets better over time' },
];

const artifactProps = ['Inspected', 'Executed', 'Reused', 'Changed', 'Versioned', 'Shared', 'Evaluated', 'Improved'];

function Transformation() {
  return (
    <section id="transformation" className="section transformation-section">
      <div className="page-width section-intro">
        <div>
          <p className="eyebrow">The transformation</p>
          <h2>From something abstract to something real.</h2>
        </div>
        <p>
          You already have knowledge, instructions and ways of working. Today they live in your head, in chats and in scattered notes. Lilka makes them
          explicit — and once something is explicit, it stops being disposable.
        </p>
      </div>
      <div className="page-width">
        <FlowChain steps={transformationChain} />
      </div>
      <div className="page-width artifact-block">
        <div className="artifact-copy">
          <p className="eyebrow">A living, refinable artifact</p>
          <h3>The result is not thrown away when the conversation ends.</h3>
          <p>It becomes something concrete you can keep working on.</p>
        </div>
        <ul className="artifact-grid" aria-label="What the resulting artifact can do">
          {artifactProps.map((prop) => (
            <li key={prop}>
              <Check size={15} /> {prop}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Paradigm() {
  return (
    <section id="paradigm" className="section paradigm-section">
      <div className="page-width section-intro">
        <div>
          <p className="eyebrow">A different architecture</p>
          <h2>Chat is an interface. It is not the system.</h2>
        </div>
        <p>
          Most AI products organize everything around the conversation. The chat stays the product, and agents, tools and memory hang off it. Lilka works the
          other way around: the system is the product, and chat is one way to reach it.
        </p>
      </div>
      <div className="page-width paradigm-compare">
        <TreeDiagram
          variant="muted"
          label="Chat-centric"
          caption="Everything hangs off the conversation"
          root="Chat"
          leaves={['Agent', 'Tools', 'Memory', 'Skills', 'Plugins']}
        />
        <TreeDiagram
          variant="accent"
          label="Lilka"
          caption="Chat is one interface into the system"
          root="Workspace / System"
          leaves={['Agents', 'Agencies', 'Knowledge', 'Skills', 'Tools / MCP', 'Processes', 'History', 'Chat']}
        />
      </div>
      <p className="page-width paradigm-note">
        The difference is structural, not cosmetic. When the system is the product, your work survives the conversation instead of resetting with it.
      </p>
    </section>
  );
}

const agentInputs = [
  { icon: <FileText size={17} />, label: 'Instructions', text: 'The role, rules and boundaries that define how the agent behaves.' },
  { icon: <BrainCircuit size={17} />, label: 'Model / provider', text: 'The model or ACP backend that actually runs the work.' },
  { icon: <ScanSearch size={17} />, label: 'Knowledge & skills', text: 'Reusable operating knowledge for specialized work.' },
  { icon: <Layers3 size={17} />, label: 'Memory', text: 'Scoped user, project and team context selected for a run.' },
  { icon: <Wrench size={17} />, label: 'Tools', text: 'The exact actions it can call, granted explicitly.' },
  { icon: <Plug size={17} />, label: 'MCP connections', text: 'External services and the tools they expose.' },
  { icon: <TerminalSquare size={17} />, label: 'Workspace', text: 'The project files and runtime that bound where work happens.' },
  { icon: <ShieldCheck size={17} />, label: 'Permissions', text: 'What it can read, write, execute and share.' },
  { icon: <History size={17} />, label: 'Execution history', text: 'Every previous run, kept and inspectable.' },
];

function Agent() {
  return (
    <section id="agent" className="section agent-section">
      <div className="page-width section-intro">
        <div>
          <p className="eyebrow">No magic — explicit systems</p>
          <h2>
            Why did the agent
            <br />
            behave that way?
          </h2>
        </div>
        <p>
          An agent should not be a mysterious personality behind a chat window. Its behavior comes from explicit things you can open, read and change — never from
          unexplained magic.
        </p>
      </div>
      <div className="page-width wide-product-layout">
        <ScreenshotFrame
          src="/images/lilka-agents-current.png"
          alt="The Lilka Workshop showing a real agent and its declared capabilities"
          caption="Lilka Workshop · a real agent contract"
        />
        <div className="explicit-inputs" aria-label="What an agent's behavior is made of">
          {agentInputs.map((input) => (
            <article className="explicit-input" key={input.label}>
              <i>{input.icon}</i>
              <div>
                <h3>{input.label}</h3>
                <p>{input.text}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
      <div className="page-width visibility-note">
        <Eye size={18} />
        <span>
          <strong>Nothing up the sleeve.</strong>
          Change the contract, not a scattered pile of personal settings — and you can always answer why an agent did what it did.
        </span>
      </div>
    </section>
  );
}

const coordination = ['Researcher', 'Writer', 'Reviewer'];
const processChain = [
  { label: 'Objective', note: 'What the work is for' },
  { label: 'Research', note: 'Gather what is needed' },
  { label: 'Planning', note: 'Decide the approach' },
  { label: 'Execution', note: 'Do the work' },
  { label: 'Review', note: 'Check the result' },
  { label: 'Evaluation', note: 'Judge the outcome', loop: true },
];

function Agency() {
  return (
    <section id="agency" className="section agency-section">
      <div className="page-width section-intro">
        <div>
          <p className="eyebrow">From agents to agencies</p>
          <h2>Agents don’t need a group chat. They need a process.</h2>
        </div>
        <p>
          Connecting agents so they talk to each other is coordination. An Agency is something stronger: a reusable way of working, with explicit steps,
          handoffs, retries and quality gates.
        </p>
      </div>
      <div className="page-width agency-contrast">
        <div className="agency-contrast-card">
          <span className="contrast-tag">Coordination</span>
          <div className="coordination-row">
            {coordination.map((role, index) => (
              <span key={role}>
                {role}
                {index < coordination.length - 1 && <em aria-hidden>↔</em>}
              </span>
            ))}
          </div>
          <p>Several agents talking to each other. Useful, but the way of working disappears when the chat ends.</p>
        </div>
        <div className="agency-contrast-card is-system">
          <span className="contrast-tag">A system</span>
          <FlowChain steps={processChain} dense />
          <p>A process you can inspect, run again and improve. The way of working becomes the reusable artifact.</p>
        </div>
      </div>
      <div className="page-width memory-proof">
        <ScreenshotFrame
          src="/images/lilka-memory-flow-current.png"
          alt="The real Memory Extraction agency flow in Lilka, from evidence selection to final notification"
          caption="A real agency · the Memory Extraction process"
        />
        <div className="proof-grid">
          <ScreenshotFrame
            src="/images/lilka-memory-agent-current.png"
            alt="The real read-only Memory Manager contract in Lilka"
            caption="Each step is an explicit contract"
          />
          <ScreenshotFrame
            src="/images/lilka-memory-trigger-current.png"
            alt="The real daily trigger configuration for the Memory Extraction agency"
            caption="And it can run on its own schedule"
          />
        </div>
      </div>
    </section>
  );
}

const evolutionLoop = [
  { label: 'Define', note: 'Make the way of working explicit' },
  { label: 'Execute', note: 'Run it on real work' },
  { label: 'Observe', note: 'Watch what actually happened' },
  { label: 'Evaluate', note: 'Judge the result' },
  { label: 'Refine', note: 'Change the artifact', loop: true },
];

function Evolution() {
  return (
    <section id="evolution" className="section evolution-section">
      <div className="page-width section-intro">
        <div>
          <p className="eyebrow">Continuous evolution</p>
          <h2>AI work should accumulate, not reset.</h2>
        </div>
        <p>
          The artifact does not just get created once. Agents, agencies, knowledge and processes get better as their implementation is refined — each execution
          feeds the next.
        </p>
      </div>
      <div className="page-width">
        <FlowChain steps={evolutionLoop} loop />
      </div>
    </section>
  );
}

function Marketplace() {
  return (
    <section id="marketplace" className="section marketplace-section">
      <div className="page-width section-intro">
        <div>
          <p className="eyebrow">Reusable ways of working</p>
          <h2>Share a system, not a template.</h2>
        </div>
        <p>
          A Marketplace agency is a way of working someone built, ran and refined — then shared. Install it, adapt it to your team, keep improving it, and publish
          your own accumulated structure back.
        </p>
      </div>
      <div className="page-width wide-product-layout">
        <ScreenshotFrame
          src="/images/lilka-marketplace-current.png"
          alt="Task Development selected in the current Lilka Marketplace"
          caption="Marketplace · install a real agency and make it yours"
        />
        <div className="capability-list marketplace-points">
          <Capability icon={<Layers3 size={18} />} title="Proven systems" text="Start from agencies like Task Development, with explicit planning, implementation and review stages." />
          <Capability icon={<Wrench size={18} />} title="Adapt it" text="Change the steps, tools and contracts so it fits how your team actually works." />
          <Capability icon={<RefreshCw size={18} />} title="Keep refining" text="Improve it through real use — the accumulated structure travels with it." />
          <Capability icon={<GitBranch size={18} />} title="Publish back" text="Share what you refined so others start from something that already works. Creator publishing is coming soon." />
        </div>
      </div>
    </section>
  );
}

const comparisonRows = [
  ['What persists', 'The explicit system — agents, agencies, history', 'Code you maintain and deploy', 'The conversation, until it resets'],
  ['Behavior', 'Inspectable contracts and runs', 'Defined through application code', 'Managed by the chat provider'],
  ['Context', 'Scoped project files, tools and memory', 'Integrated by the development team', 'Attached or pasted per conversation'],
  ['Reuse', 'Shareable agencies, skills and harnesses', 'Reusable code and workflow definitions', 'Reusable prompts or assistants'],
  ['Improvement', 'Refined through visible execution history', 'Refined by editing and redeploying code', 'Starts over each session'],
];

function WhyLilka() {
  return (
    <section id="why-lilka" className="section comparison-section">
      <div className="page-width section-intro">
        <div>
          <p className="eyebrow">Why Lilka</p>
          <h2>Why does Lilka need to exist?</h2>
        </div>
        <p>
          Because there is a difference between a <strong>temporary interaction</strong> and a <strong>persistent, explicit system of work</strong>. Chats and
          frameworks are useful, but the way you work should not disappear when a session ends or live only inside code.
        </p>
      </div>
      <div className="page-width comparison-table-wrap">
        <table className="comparison-table">
          <thead>
            <tr>
              <th>The difference</th>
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

const trustChain = ['Explicit capabilities', 'Visible context', 'Inspectable execution', 'Controlled permissions', 'Execution history'];

function Trust() {
  return (
    <section id="trust" className="section trust-section">
      <div className="page-width section-intro">
        <div>
          <p className="eyebrow">Trust through transparency</p>
          <h2>Trust comes from understanding the system.</h2>
        </div>
        <p>
          Not from a promise or a list of policy links. When capabilities, context, execution and permissions are all visible, trust is something you can verify
          for yourself — before you scale anything.
        </p>
      </div>
      <div className="page-width trust-flow">
        <ul className="trust-inputs">
          {trustChain.map((item) => (
            <li key={item}>
              <Check size={15} /> {item}
            </li>
          ))}
        </ul>
        <span className="trust-arrow" aria-hidden>
          ↓
        </span>
        <div className="trust-result">Trust</div>
      </div>
    </section>
  );
}

const plans = [
  {
    name: 'Local',
    price: 'Free',
    description: 'Build and run powerful agent systems on your own computer.',
    features: ['Local agents and agencies', 'Projects, harness and history', 'Free Marketplace', 'Bring your own AI keys'],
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
    features: ['Everything in Cloud Pro', 'Organizations and governance', 'Shared harnesses', 'Onboarding and support'],
    cta: 'Contact us',
    href: teamsContactUrl,
  },
];

function Pricing({ downloads }: { downloads: DownloadLinks }) {
  return (
    <section id="pricing" className="section pricing-section">
      <div className="page-width section-intro">
        <div>
          <p className="eyebrow">Pricing</p>
          <h2>Start local. Scale when your team is ready.</h2>
        </div>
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
      'Yes. Lilka is designed around inspectable contracts: models, instructions, tools, skills, memory, permissions, triggers and workflow structure remain visible and editable, and the harness is versioned in Git.',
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

function Closing({ downloads }: { downloads: DownloadLinks }) {
  return (
    <section className="closing">
      <div className="page-width closing-inner">
        <img src={officialLogo} alt="" />
        <p className="eyebrow">Make how you work explicit</p>
        <h2>
          Not another chat.
          <br />
          A system that evolves.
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

/* --- Shared structural primitives (no invented product UI) --- */

type FlowStep = { label: string; note?: string; loop?: boolean };

function FlowChain({ steps, loop = false, dense = false }: { steps: FlowStep[]; loop?: boolean; dense?: boolean }) {
  return (
    <ol className={`flow-chain${loop ? ' is-loop' : ''}${dense ? ' is-dense' : ''}`}>
      {steps.map((step, index) => (
        <li className={`flow-node${step.loop ? ' is-loop-node' : ''}`} key={step.label}>
          <span className="flow-index">{String(index + 1).padStart(2, '0')}</span>
          <span className="flow-label">{step.label}</span>
          {step.note && <span className="flow-note">{step.note}</span>}
          {index < steps.length - 1 && (
            <span className="flow-arrow" aria-hidden>
              →
            </span>
          )}
          {loop && index === steps.length - 1 && (
            <span className="flow-arrow flow-arrow-loop" aria-hidden>
              ↺
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function TreeDiagram({
  variant,
  label,
  caption,
  root,
  leaves,
}: {
  variant: 'muted' | 'accent';
  label: string;
  caption: string;
  root: string;
  leaves: string[];
}) {
  return (
    <figure className={`tree-diagram tree-${variant}`}>
      <div className="tree-head">
        <span className="tree-tag">{label}</span>
        <ListTree size={16} />
      </div>
      <div className="tree-root">{root}</div>
      <ul className="tree-leaves">
        {leaves.map((leaf) => (
          <li key={leaf} className={leaf === 'Chat' && variant === 'accent' ? 'is-chat' : undefined}>
            {leaf}
          </li>
        ))}
      </ul>
      <figcaption>{caption}</figcaption>
    </figure>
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

function ScreenshotFrame({ src, alt, caption = 'Real Lilka Desktop interface' }: { src: string; alt: string; caption?: string }) {
  return (
    <figure className="screenshot-frame">
      <img src={src} alt={alt} />
      <figcaption>{caption}</figcaption>
    </figure>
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
          <p>Where ways of working become explicit, executable, refinable systems.</p>
        </div>
        <div className="footer-group">
          <strong>Product</strong>
          <a href="#transformation">How it works</a>
          <a href="#agency">Agencies</a>
          <a href="#marketplace">Marketplace</a>
          <a href="#pricing">Pricing</a>
        </div>
        <div className="footer-group">
          <strong>Source available</strong>
          <a href={githubRepositoryUrl} target="_blank" rel="noreferrer">
            <GitBranch size={14} /> GitHub repository
          </a>
          <a href={documentationUrl} target="_blank" rel="noreferrer">
            Documentation
          </a>
        </div>
        <div className="footer-group">
          <strong>Legal</strong>
          <a href="/privacy">Privacy</a>
          <a href="/retention">Data retention</a>
          <a href="/terms">Terms of use</a>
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
