import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { LegalFooter, LegalHeader } from './LegalPage';

/**
 * The Trust page the brand direction asks for: separate and deep, tied to the "No magic" line.
 * It explains where things run, what can leave the machine, and how to report a problem — in plain
 * terms, without dropping legal boilerplate into the middle of the pitch. Preview-honest: it does
 * not claim guarantees the product cannot yet make.
 */

type TrustSection = {
  id: string;
  title: string;
  paragraphs: string[];
  points?: { term: string; body: string }[];
};

const sections: TrustSection[] = [
  {
    id: 'architecture',
    title: 'Where Lilka runs',
    paragraphs: [
      'Lilka is a desktop workspace. The app, your projects, agent configuration, and run history live on your machine. There is no Lilka account required to run it locally, and no central server that has to see your work for the app to function.',
      'When an agent needs a model, the request goes from your machine to the provider you configured — directly, or through a coding agent over ACP. Lilka is the workspace around that call; it is not a relay you have to route your data through.',
    ],
  },
  {
    id: 'data-flow',
    title: 'What leaves your machine, and when',
    paragraphs: [
      'The only content that leaves your machine during a run is what a request needs: the prompt, the context an agent loads for the task, and the tool results it reads back. That goes to the model provider you chose for that agent, under that provider’s terms.',
      'You can read the full trail of what ran — the tools called, the files touched, the reasoning kept. The record is the conversation itself, so “what did it send?” is a question you can answer by looking, not by trusting a summary.',
    ],
  },
  {
    id: 'providers',
    title: 'Providers and keys',
    paragraphs: [
      'You bring your own provider keys, or connect a coding agent over ACP. Keys are stored locally and are excluded from anything Lilka shares — they are never written into a project’s versioned harness.',
    ],
    points: [
      {
        term: 'Your keys, your terms',
        body: 'Each model call is governed by the agreement you have with that provider. Lilka does not sit between you and them as a required intermediary.',
      },
      { term: 'Local storage', body: 'Credentials live on the machine that uses them and stay out of shared project snapshots.' },
    ],
  },
  {
    id: 'permissions',
    title: 'Permissions and sandboxing',
    paragraphs: [
      'Every agent gets exactly the tools you grant it — nothing more. Permissions are per-agent, fine-grained, set once, and enforced on every run. A commit agent can be allowed to commit while file deletion stays off.',
      'Tools that touch your system — files, terminal, git — run with the scope you define for the project. The point of the permission model is that a capability an agent was never given is a capability it cannot use, no matter what a prompt says.',
    ],
  },
  {
    id: 'memory',
    title: 'Memory: project vs. personal',
    paragraphs: [
      'Project memory and personal memory are kept separate. The shareable project harness — agents, agencies, skills, tools, MCP configuration, commands — can be versioned in git for your team. Personal memory stores and credentials are excluded from that snapshot and stay on your machine.',
    ],
  },
  {
    id: 'telemetry',
    title: 'Telemetry and training',
    paragraphs: [
      'Lilka does not train models on your work. Model providers you connect handle your requests under their own terms — review those for how each provider treats data sent to it.',
      'Lilka is in developer preview. As product telemetry is introduced, it will be documented here and controllable, and this page will say plainly what is collected and why before it ships on by default.',
    ],
  },
  {
    id: 'disclosure',
    title: 'Reporting a security issue',
    paragraphs: [
      'Found something? Report it privately so it can be fixed before it is public. Email security@lilka.tech with steps to reproduce and the affected version. We will acknowledge the report, keep you updated, and credit you if you would like once a fix ships.',
      'Please do not open a public issue for a vulnerability, and do not test against infrastructure or accounts that are not your own.',
    ],
  },
];

const summary = [
  'Runs locally on your machine — no required central server, no account to run it.',
  'You bring your own provider keys or connect a coding agent over ACP.',
  'Per-agent, fine-grained permissions, enforced on every run.',
  'Personal memory and credentials never leave the machine.',
  'No training on your work; provider terms govern each model call.',
  'Private security disclosure at security@lilka.tech.',
];

export function SecurityPage() {
  const reduced = useReducedMotion();

  return (
    <div className={`legal-shell${reduced ? ' is-reduced' : ''}`}>
      <LegalHeader />
      <main className="legal-main">
        <div className="legal-hero">
          <p className="eyebrow">Trust</p>
          <h1>No magic. See how it works, end to end.</h1>
          <p className="legal-intro">
            Lilka runs on your machine and is clear about the rest. Here is where things run, what leaves your machine, how permissions are enforced, and how to
            report a problem.
          </p>
          <p className="legal-date">Developer preview</p>
        </div>

        <aside className="legal-notice">
          Lilka is in developer preview and evolving quickly. This page describes how the current desktop build behaves; storage formats and behavior may change
          before the first stable release. Where a capability is not built yet, it is described as future work, not as a promise.
        </aside>

        <section className="legal-summary" aria-label="Summary">
          <h2>At a glance</h2>
          <ul>
            {summary.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <nav className="legal-toc" aria-label="Table of contents">
          <h2>Contents</h2>
          <ol>
            {sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="legal-sections">
          {sections.map((section) => (
            <section key={section.id} id={section.id}>
              <h2>{section.title}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              {section.points && (
                <ul className="legal-list">
                  {section.points.map((point) => (
                    <li key={point.term}>
                      <strong>{point.term}.</strong> {point.body}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        <nav className="legal-related" aria-label="Related documents">
          <h2>Related documents</h2>
          <div className="legal-related-grid">
            <a href="/privacy" className="legal-related-card">
              <strong>Privacy policy</strong>
              <span>How Lilka processes personal data across the app, site, and marketplace.</span>
            </a>
            <a href="/retention" className="legal-related-card">
              <strong>Data retention</strong>
              <span>Retention periods, deletion, and storage policies.</span>
            </a>
          </div>
        </nav>
      </main>
      <LegalFooter />
    </div>
  );
}
