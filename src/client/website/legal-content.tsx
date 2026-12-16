import type { ReactNode } from 'react';

export const legalVersion = 'September 14, 2026';
export const privacyContactEmail = 'contact@lilka.tech';
export const supportEmail = 'support@lilka.tech';

export type LegalKind = 'privacy' | 'retention' | 'terms';

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

export interface LegalDocument {
  kind: LegalKind;
  eyebrow: string;
  title: string;
  intro: string;
  summary: string[];
  sections: LegalSection[];
}

const relatedLinks: Record<LegalKind, Array<{ kind: LegalKind; label: string; description: string }>> = {
  privacy: [
    { kind: 'retention', label: 'Data retention', description: 'Retention periods, export, and deletion' },
    { kind: 'terms', label: 'Terms of use', description: 'Rules for Desktop, Cloud, and Marketplace' },
  ],
  retention: [
    { kind: 'privacy', label: 'Privacy', description: 'What data we process and why' },
    { kind: 'terms', label: 'Terms of use', description: 'Obligations and liability limits' },
  ],
  terms: [
    { kind: 'privacy', label: 'Privacy', description: 'Personal and technical data processing' },
    { kind: 'retention', label: 'Data retention', description: 'How long we keep records' },
  ],
};

export function legalRelatedLinks(kind: LegalKind) {
  return relatedLinks[kind];
}

function retentionTable() {
  return (
    <div className="legal-table-wrap">
      <table className="legal-table">
        <thead>
          <tr>
            <th>Category</th>
            <th>Location</th>
            <th>Default period</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Projects, conversations, memories, and agent configuration</td>
            <td>Local device (Lilka Desktop)</td>
            <td>While you keep the data on the device</td>
          </tr>
          <tr>
            <td>Workspace folders and project files</td>
            <td>Your local filesystem</td>
            <td>Under your control — Lilka does not delete project folders automatically</td>
          </tr>
          <tr>
            <td>Runs, logs, artifacts, and webhook payloads</td>
            <td>Lilka Cloud</td>
            <td>Up to 30 days (configurable per endpoint, max 365 days)</td>
          </tr>
          <tr>
            <td>Account, organization, and authentication metadata</td>
            <td>Lilka services</td>
            <td>While the account is active + post-closure period</td>
          </tr>
          <tr>
            <td>Billing, fraud prevention, and audit records</td>
            <td>Lilka services / payment processors</td>
            <td>As required by applicable legal and accounting rules</td>
          </tr>
          <tr>
            <td>Support tickets</td>
            <td>Lilka services</td>
            <td>Up to 24 months after ticket closure</td>
          </tr>
          <tr>
            <td>Records under legal hold</td>
            <td>Lilka Cloud</td>
            <td>Until the hold is released or defined expiry</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export const legalDocuments: Record<LegalKind, LegalDocument> = {
  privacy: {
    kind: 'privacy',
    eyebrow: 'Privacy policy',
    title: 'Privacy at Lilka',
    intro:
      'Lilka is a local-first workspace for building, running, and sharing AI agents. This policy describes what data we process, on which surfaces (Desktop, Cloud, and website), and what controls you have.',
    summary: [
      'Projects used only on Desktop stay predominantly on your device.',
      'Prompts and inputs may be sent to the AI or ACP provider you choose.',
      'Lilka Cloud workloads follow tenant isolation, configurable retention, and deletion controls.',
      'We do not sell personal data. We share information only to operate the service or comply with law.',
    ],
    sections: [
      {
        id: 'contributions',
        title: 'Contributions and public data',
        body: (
          <>
            <p>
              The contribution flow uses your GitHub account to publicly record the name you provide, username, PR, date, agreement version, and document hash.
              The local preparation page does not send or store your name on our servers; you publish the comment on GitHub yourself. Public contributor
              profiles may appear on the website. Do not publish confidential data in the declaration. Site assets are served by Lilka itself, without requests
              to Google Fonts.
            </p>
            <p>
              <a href="/contribute">Read the contributor agreement</a> · <a href="/contributors">Project credits</a>
            </p>
          </>
        ),
      },
      {
        id: 'scope',
        title: '1. Scope and controller',
        body: (
          <>
            <p>
              This policy applies to lilka.tech, Lilka Desktop, Lilka Cloud services (coming soon), webhooks, marketplace, and related support communications.
            </p>
            <p>
              For privacy law purposes, the controller is Lilka Tech. Questions and data subject requests can be sent to{' '}
              <a href={`mailto:${privacyContactEmail}`}>{privacyContactEmail}</a>.
            </p>
          </>
        ),
      },
      {
        id: 'surfaces',
        title: '2. Product surfaces',
        body: (
          <>
            <p>
              <strong>Lilka Desktop</strong> stores projects, agents, lines, memories, conversations, and settings primarily on the local device — portable
              resources (memories, skills, agents, lines, hooks, and tools) live in <code>~/.agents/</code> and <code>./.agents/</code>, while Lilka-exclusive
              runtime state (such as the local SQLite database) lives in <code>~/.config/lilkatech/lilka/</code>.
            </p>
            <p>
              <strong>Work and Harness</strong> organize conversations, files, changes, and shared project resources. Sharing harness via Git replicates only
              what you publish — credentials, providers, and local paths stay private.
            </p>
            <p>
              <strong>Lilka Cloud</strong> (coming soon) will process authorized workloads (runs, webhooks, schedules, artifacts, and logs) on managed
              infrastructure with tenant segregation.
            </p>
            <p>
              <strong>Marketplace</strong> displays public package metadata (name, description, summarized flow). Local installation does not expose internal
              prompts, proprietary skills, or package secrets.
            </p>
          </>
        ),
      },
      {
        id: 'data',
        title: '3. Data we may process',
        body: (
          <>
            <ul className="legal-list">
              <li>
                <strong>Account and organization:</strong> name, email, tenant identifiers, preferences, and authentication records.
              </li>
              <li>
                <strong>Agent configuration:</strong> prompts, instructions, skills, tools, permissions, triggers, and line structure.
              </li>
              <li>
                <strong>Execution:</strong> messages, tool calls, traces, journals, diffs, and task metadata.
              </li>
              <li>
                <strong>Memory:</strong> entries scoped to <em>user</em>, <em>project</em>, <em>line</em>, or <em>agent</em>, per policies visible in the
                product.
              </li>
              <li>
                <strong>Project:</strong> local paths, linked Git repositories, commands, and harness metadata — not the full content of your files unless an
                agent or workload explicitly accesses them.
              </li>
              <li>
                <strong>Cloud:</strong> webhook payloads, runs, logs, artifacts, and endpoint configuration.
              </li>
              <li>
                <strong>Billing and support:</strong> subscribed plan, invoices, communications, and support records.
              </li>
              <li>
                <strong>Technical telemetry:</strong> errors, latency, app version, and aggregated usage events for diagnostics and security.
              </li>
            </ul>
            <p>Provider credentials (API keys, OAuth) and integration secrets are stored with segregation and should not appear in operational logs.</p>
          </>
        ),
      },
      {
        id: 'providers',
        title: '4. AI providers and integrations',
        body: (
          <>
            <p>
              You choose models, providers, and ACP agents. When an agent runs, prompts, selected context, and required attachments may be transmitted to the
              configured provider, which processes data under its own terms.
            </p>
            <p>
              MCP integrations, plugins, and third-party services follow their respective providers' policies. Review tool permissions before granting them to
              an agent.
            </p>
          </>
        ),
      },
      {
        id: 'purposes',
        title: '5. Purposes and legal bases',
        body: (
          <ul className="legal-list">
            <li>Authenticate users and administer organizations (contract performance).</li>
            <li>Run agents, lines, triggers, and requested workloads (contract performance).</li>
            <li>Measure quotas, prevent abuse, and protect the platform (legitimate interest and security).</li>
            <li>Process payments and issue fiscal records (contract performance and legal obligation).</li>
            <li>Diagnose failures, improve reliability, and provide support (legitimate interest).</li>
            <li>Comply with legal obligations, court orders, and authority requests.</li>
          </ul>
        ),
      },
      {
        id: 'sharing',
        title: '6. Sharing',
        body: (
          <>
            <p>We may share data with:</p>
            <ul className="legal-list">
              <li>AI, ACP, and MCP providers you choose.</li>
              <li>Infrastructure, storage, observability, and payment vendors under contract and minimum access.</li>
              <li>Legal and professional advisors when necessary and under confidentiality.</li>
              <li>Authorities when required by law or to defend rights in proper proceedings.</li>
            </ul>
            <p>We do not sell personal data.</p>
          </>
        ),
      },
      {
        id: 'security',
        title: '7. Security',
        body: (
          <p>
            We apply tenant segregation, access control, secret encryption, audit trails, and monitoring. On Desktop, you are also responsible for the OS,
            backups, folder permissions, and capabilities granted to agents.
          </p>
        ),
      },
      {
        id: 'rights',
        title: '8. Your rights',
        body: (
          <>
            <p>Under GDPR, LGPD, and applicable law, you may request:</p>
            <ul className="legal-list">
              <li>confirmation of processing and access;</li>
              <li>correction of incomplete or outdated data;</li>
              <li>anonymization, restriction, or deletion of unnecessary data;</li>
              <li>portability, where applicable;</li>
              <li>information about sharing and consent, when used.</li>
            </ul>
            <p>
              Send requests to <a href={`mailto:${privacyContactEmail}`}>{privacyContactEmail}</a>. We may ask for identity verification. See the{' '}
              <a href="/retention">retention policy</a> for periods and deletion.
            </p>
          </>
        ),
      },
      {
        id: 'changes',
        title: '9. Changes',
        body: (
          <p>
            We may update this policy with a new effective date. Material changes will be communicated on the site or by email when appropriate. Continued use
            after the effective date constitutes notice of the published version.
          </p>
        ),
      },
    ],
  },
  retention: {
    kind: 'retention',
    eyebrow: 'Retention policy',
    title: 'Data retention and deletion',
    intro:
      'This policy defines how long we keep different categories of data, how to request export or deletion, and when legal retention may suspend erasure.',
    summary: [
      'Desktop local data stays on your device until you remove it.',
      'In Cloud, operational logs and artifacts follow a default 30-day retention, configurable per endpoint.',
      'Billing and audit may require longer periods by legal obligation.',
      'Legal hold suspends deletion of specific records until formally released.',
    ],
    sections: [
      {
        id: 'contributions',
        title: 'Contribution record retention',
        body: (
          <>
            <p>
              Acceptance comments and authorship history remain on GitHub while available, subject to platform rules and the need to prove rights over
              incorporated contributions. Requests to correct or reduce exposure on the contributors page go to contact@lilka.tech. Deleting app data does not
              automatically remove commits or public contribution records. The license for an incorporated contribution does not depend on keeping your name on
              the contributors page.
            </p>
            <p>
              <a href="/contribute">Read the contributor agreement</a> · <a href="/contributors">Project credits</a>
            </p>
          </>
        ),
      },
      {
        id: 'principles',
        title: '1. Principles',
        body: (
          <p>
            We retain data only as long as needed to operate the product, fulfill contracts, resolve disputes, maintain security, and meet legal obligations.
            When a period expires, we delete or anonymize according to data type and backup cycles.
          </p>
        ),
      },
      {
        id: 'periods',
        title: '2. Periods by category',
        body: (
          <>
            <p>The periods below describe the default during developer preview. Commercial plans may define different limits in contract.</p>
            {retentionTable()}
          </>
        ),
      },
      {
        id: 'local',
        title: '3. Local data (Desktop)',
        body: (
          <>
            <p>
              The local database, caches, recordings, and app state remain on the device. Uninstalling Lilka Desktop does not automatically remove project
              folders, portable <code>~/.agents/</code> files, or the local app data directory (<code>~/.config/lilkatech/lilka/</code>).
            </p>
            <p>
              To delete local data, remove projects in the app, delete associated folders, and optionally delete the local app data directory (
              <code>~/.config/lilkatech/lilka/</code>) and portable profile (<code>~/.agents/</code>) manually after backup.
            </p>
          </>
        ),
      },
      {
        id: 'cloud',
        title: '4. Lilka Cloud data',
        body: (
          <>
            <p>
              Runs, events, logs, and webhook artifacts are deleted after the endpoint or tenant retention period. The default is <strong>30 days</strong>,
              adjustable between 1 and 365 days per webhook endpoint when the feature is available on your plan.
            </p>
            <p>Account metadata may remain for an additional period after closure for audit, pending billing, and fraud prevention.</p>
          </>
        ),
      },
      {
        id: 'deletion',
        title: '5. Account and tenant deletion',
        body: (
          <>
            <p>The deletion flow is verifiable and may include:</p>
            <ol className="legal-list legal-list-ordered">
              <li>request by tenant owner or data subject;</li>
              <li>identity confirmation and cooling-off period, when applicable;</li>
              <li>blocking new workloads;</li>
              <li>deletion of operational data within retention periods;</li>
              <li>retention of minimum records required by law.</li>
            </ol>
            <p>
              Send requests to <a href={`mailto:${privacyContactEmail}`}>{privacyContactEmail}</a> with subject &quot;Data deletion&quot;.
            </p>
          </>
        ),
      },
      {
        id: 'legal-hold',
        title: '6. Legal hold',
        body: (
          <p>
            We may suspend deletion of specific records during investigation, dispute, court order, or regulatory obligation. The hold is lifted when the
            restriction ends. Backups expire on their own cycles and are not restored after confirmed deletion, except where law requires.
          </p>
        ),
      },
      {
        id: 'export',
        title: '7. Export',
        body: (
          <>
            <p>Before deleting a critical tenant or project, export what you need to preserve:</p>
            <ul className="legal-list">
              <li>
                <strong>Desktop:</strong> project folders, harness in Git, and snapshots via native app features.
              </li>
              <li>
                <strong>Cloud:</strong> export request by tenant owner, subject to plan and account status.
              </li>
            </ul>
            <p>
              For assisted export, contact <a href={`mailto:${privacyContactEmail}`}>{privacyContactEmail}</a>.
            </p>
          </>
        ),
      },
    ],
  },
  terms: {
    kind: 'terms',
    eyebrow: 'Terms of use',
    title: 'Lilka Terms',
    intro:
      'By using Lilka Desktop, Cloud services (coming soon), the website, or marketplace, you agree to these terms. During developer preview, features, limits, pricing, and availability may change with notice.',
    summary: [
      'You are responsible for agent permissions, reviewing outputs, and authorized project use.',
      'Source code is available under Elastic License 2.0 — commercial use allowed with competing-SaaS restrictions.',
      'Lilka Cloud and Marketplace have additional rules for quotas, content, and payments.',
      'Developer preview is provided without guarantee of continuous availability.',
    ],
    sections: [
      {
        id: 'contributions',
        title: 'Contributions, authorship, and demonstrations',
        body: (
          <>
            <p>
              Submitting product contributions follows the contributor agreement, granting permission to incorporate, adapt, distribute, and sublicense the work
              while preserving authorship. Opening a PR or visiting the site does not replace authenticated acceptance. No PR is merged automatically. Website
              product tours are recorded from the real Lilka desktop UI with zoom and click overlays; they illustrate capabilities and are not a guarantee of
              results in your environment. Capabilities depend on installed version, permissions, backend, and chosen model.
            </p>
            <p>
              <a href="/contribute">Read the contributor agreement</a> · <a href="/contributors">Project credits</a>
            </p>
          </>
        ),
      },
      {
        id: 'acceptance',
        title: '1. Acceptance and eligibility',
        body: (
          <p>
            You must have legal capacity to contract and may use the service only on behalf of organizations you are authorized to represent. By creating an
            account or installing the app, you represent that information provided is accurate and that you will keep credentials secure.
          </p>
        ),
      },
      {
        id: 'service',
        title: '2. Service description',
        body: (
          <>
            <p>Lilka provides:</p>
            <ul className="legal-list">
              <li>
                <strong>Desktop:</strong> local workspace for agents, lines, memory, Work, Harness, and integrated marketplace.
              </li>
              <li>
                <strong>Cloud (coming soon):</strong> continuous execution of authorized workloads, webhooks, schedules, logs, and artifacts.
              </li>
              <li>
                <strong>Marketplace:</strong> catalog of agents, lines, skills, themes, and packages published by Lilka and third parties.
              </li>
            </ul>
            <p>Features may require a minimum app version, configured provider, or specific plan.</p>
          </>
        ),
      },
      {
        id: 'agents',
        title: '3. Agents, automation, and your responsibility',
        body: (
          <>
            <p>
              Agents may read files, run commands, call APIs, and modify repositories according to granted capabilities. Outputs may be incorrect, incomplete,
              or cause unintended effects.
            </p>
            <p>
              You are responsible for reviewing permissions, prompts, triggers, memories, and results before production or sensitive data use. Lilka does not
              replace human judgment or your organization's audit.
            </p>
          </>
        ),
      },
      {
        id: 'acceptable-use',
        title: '4. Acceptable use',
        body: (
          <ul className="legal-list">
            <li>Do not use Lilka for illegal activity, intrusion, malware, fraud, or violation of third-party rights.</li>
            <li>Do not bypass quota limits, tenant isolation, or security controls.</li>
            <li>Do not publish marketplace content without rights or that exposes third-party secrets.</li>
            <li>Do not abuse infrastructure through unauthorized automated load.</li>
          </ul>
        ),
      },
      {
        id: 'cloud-byok',
        title: '5. Cloud, BYOK, and third-party costs',
        body: (
          <>
            <p>
              Cloud plans are subject to quotas, fair use, and regional availability. AI provider keys and accounts (BYOK) belong to the user; those provider
              costs are not included unless expressly stated.
            </p>
            <p>We may suspend workloads that pose security, abuse, or payment risk.</p>
          </>
        ),
      },
      {
        id: 'marketplace',
        title: '6. Marketplace',
        body: (
          <>
            <p>
              Creators must have rights to what they publish and respect third-party package licenses. Public preview does not expose internal prompts,
              proprietary skills, or secrets.
            </p>
            <p>
              Paid purchases, creator payouts, and specific commercial terms will be governed by additional contract when available. Until then, free
              installations follow each package's declared license.
            </p>
          </>
        ),
      },
      {
        id: 'license',
        title: '7. Software license',
        body: (
          <p>
            Lilka source code is available under the <strong>Elastic License 2.0</strong>. You may use, copy, modify, and redistribute per the license, but may
            not offer Lilka — or a substantially equivalent modified version — as a managed hosted service to third parties. The Lilka name and brand are not
            licensed with the code.
          </p>
        ),
      },
      {
        id: 'ip',
        title: '8. Intellectual property and feedback',
        body: (
          <p>
            You retain rights to your projects, prompts, and content. You grant Lilka a limited license to host, process, and display that content only to
            operate the service. Suggestions may guide improvements, but using the app does not transfer your projects to Lilka. Code, design, and documentation
            submitted for product integration follow the agreement at /contribute, with verifiable acceptance and authorship credit.
          </p>
        ),
      },
      {
        id: 'availability',
        title: '9. Developer preview, warranties, and liability',
        body: (
          <>
            <p>
              During developer preview, the service is provided &quot;as is&quot;, without guarantee of continuous availability or error-free operation. To the
              extent permitted by law, Lilka's total liability is limited to amounts paid for the service in the twelve months before the event giving rise to
              the claim.
            </p>
            <p>Nothing in these terms excludes liabilities that cannot be limited by law, including fraud or consumer rights violations where applicable.</p>
          </>
        ),
      },
      {
        id: 'termination',
        title: '10. Termination',
        body: (
          <p>
            You may stop using Lilka at any time. We may suspend or close accounts that violate these terms or pose risk. After termination, cloud data follows
            the <a href="/retention">retention policy</a>.
          </p>
        ),
      },
      {
        id: 'changes-contact',
        title: '11. Changes and contact',
        body: (
          <p>
            We may update these terms with notice and a new effective date. Legal or contractual questions:{' '}
            <a href={`mailto:${privacyContactEmail}`}>{privacyContactEmail}</a>. Technical support: <a href={`mailto:${supportEmail}`}>{supportEmail}</a>.
          </p>
        ),
      },
    ],
  },
};
