import type { WebsiteLocale } from '../i18n/routing';
import type { LandingVisualKey } from '../landing-media';

export type PlatformId = 'mac' | 'windows' | 'linux';
export type LineFlowId = 'feature-delivery' | 'pr-review';
export type LayerTabId = 'workspace' | 'memory' | 'models' | 'ambient';

export interface SiteCopy {
  locale: WebsiteLocale;
  brand: {
    name: string;
    homeAriaLabel: string;
  };
  nav: {
    label: string;
    product: string;
    process: string;
    lines: string;
    harness: string;
    explore: string;
    papers: string;
    company: string;
    download: string;
    openMenu: string;
    closeMenu: string;
    languageLabel: string;
    allPlatforms: string;
  };
  footer: {
    copyright: string;
    versionBadge: string;
    github: string;
    githubUrl: string;
    docs: string;
    docsUrl: string;
    changelog: string;
    changelogUrl: string;
    legalNavLabel: string;
    links: {
      product: string;
      company: string;
      papers: string;
      security: string;
      privacy: string;
      retention: string;
      terms: string;
      contribute: string;
      contributors: string;
    };
  };
  downloadModal: {
    tag: string;
    title: string;
    subtitle: string;
    recommendedBadge: string;
    closeLabel: string;
    footnote: string;
    platforms: Record<PlatformId, { name: string; arch: string; detail: string }>;
  };
  legalNotice: {
    englishOnlyNotice: string;
    viewEnglishLegal: string;
  };
  landing: {
    hero: {
      id: string;
      eyebrow: string;
      title: string;
      subtitle: string;
      primaryCta: string;
      secondaryCta: string;
      pillarsAriaLabel: string;
      pillars: readonly { title: string; detail: string }[];
      visualAlt: string;
    };
    process: {
      id: string;
      tag: string;
      title: string;
      paragraphs: readonly string[];
      tableCaption: string;
      axisHeader: string;
      looseHeader: string;
      lineHeader: string;
      rows: readonly { axis: string; loose: string; line: string }[];
      concepts: readonly { title: string; description: string; mono: boolean }[];
    };
    lines: {
      id: string;
      tag: string;
      title: string;
      subtitle: string;
      domainNote: string;
      tablistLabel: string;
      labels: {
        scope: string;
        handoff: string;
        loopBadge: string;
        outcomeLabel: string;
        gateBadge: string;
        humanGateBadge: string;
      };
      flows: readonly {
        id: LineFlowId;
        tabLabel: string;
        badge: string;
        title: string;
        summary: string;
        returnLoop: {
          fromIndex: string;
          fromName: string;
          toIndex: string;
          toName: string;
          label: string;
          summary: string;
        };
        outcome: string;
        stations: readonly {
          index: string;
          name: string;
          role: string;
          description: string;
          scope: string;
          handoff: string;
          gateKind?: 'quality' | 'human';
        }[];
      }[];
      visualAlt: string;
    };
    harness: {
      id: string;
      tag: string;
      title: string;
      paragraphs: readonly string[];
      pillars: readonly { title: string; code: string; detail: string }[];
      hooksCaption: string;
      hooksAlt: string;
      gitCaption: string;
      gitAlt: string;
    };
    beyond: {
      id: string;
      tag: string;
      title: string;
      subtitle: string;
      tablistLabel: string;
      tabs: readonly {
        id: LayerTabId;
        tabLabel: string;
        eyebrow: string;
        title: string;
        summary: string;
        badge?: string;
        visualKey: LandingVisualKey;
        visualAlt: string;
        bullets: readonly { label: string; detail: string }[];
      }[];
    };
    research: {
      id: string;
      tag: string;
      title: string;
      summary: string;
      cta: string;
      note: string;
      cards: readonly {
        slug: string;
        category: string;
        status: string;
        title: string;
        excerpt: string;
      }[];
    };
    download: {
      id: string;
      tag: string;
      title: string;
      body: string;
      button: string;
      docsButton: string;
      platformsButton: string;
      docsUrl: string;
      previewNote: string;
    };
  };
  company: {
    eyebrow: string;
    title: string;
    subtitle: string;
    primaryCta: string;
    secondaryCta: string;
    note: string;
    thesis: {
      label: string;
      title: string;
      paragraphs: readonly string[];
    };
    product: {
      label: string;
      title: string;
      kind: string;
      name: string;
      description: string;
      cta: string;
    };
    principles: {
      label: string;
      title: string;
      items: readonly { title: string; body: string }[];
    };
    license: {
      label: string;
      title: string;
      body: string;
      linkLabel: string;
    };
    contact: {
      label: string;
      title: string;
      body: string;
      email: string;
      github: string;
      githubLabel: string;
    };
  };
  security: {
    eyebrow: string;
    title: string;
    intro: string;
    dateLabel: string;
    notice: string;
    summaryTitle: string;
    summary: readonly string[];
    tocTitle: string;
    sections: readonly {
      id: string;
      title: string;
      paragraphs: readonly string[];
      points?: readonly { term: string; body: string }[];
    }[];
    relatedTitle: string;
    related: readonly { href: string; title: string; description: string }[];
  };
  contributors: {
    eyebrow: string;
    title: string;
    intro: string;
    joinTitle: string;
    joinBody: string;
    joinCta: string;
    recognitionTitle: string;
    recognitionPrefix: string;
    contactEmail: string;
  };
  papersUi: {
    eyebrow: string;
    title: string;
    lede: string;
    allCategories: string;
    filterLegend: string;
    countSingular: string;
    countPlural: string;
    featuredLabel: string;
    archiveHeading: string;
    categoryHeadingPrefix: string;
    thesisLabel: string;
    readFullCta: string;
    readCta: string;
    readTimeSuffix: string;
    draftLabel: string;
    byPrefix: string;
    backLink: string;
    loadingLabel: string;
    tocLabel: string;
    relatedHeading: string;
    apiUnavailableTitle: string;
    apiUnavailableBody: string;
    retryButton: string;
    emptyTitle: string;
    emptyBody: string;
    notFoundTitle: string;
    notFoundBodyPrefix: string;
    errorTitle: string;
    errorBodyPrefix: string;
    allPapersButton: string;
    benchmarks: {
      headingFallback: string;
      statusPending: string;
      statusPartial: string;
      statusComplete: string;
      updatedPrefix: string;
      plannedSuitesTitle: string;
      metricsTitle: string;
      captionPending: string;
      captionComplete: string;
      columns: {
        model: string;
        harness: string;
        suite: string;
        score: string;
        costUsd: string;
        latency: string;
        tokens: string;
        notes: string;
      };
    };
  };
}
