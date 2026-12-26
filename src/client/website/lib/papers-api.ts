export type PaperStatus = 'draft' | 'published';

export type PaperBenchmarkStatus = 'pending' | 'partial' | 'complete';

export interface PaperBenchmarkEntry {
  model: string;
  harness: string;
  suite: string;
  score: string;
  costUsd?: string;
  latency?: string;
  tokens?: string;
  notes?: string;
}

export interface PaperBenchmarksBlock {
  status: PaperBenchmarkStatus;
  headline: string;
  methodologyNote: string;
  plannedSuites: string[];
  metricsTracked: string[];
  entries: PaperBenchmarkEntry[];
  updatedAt?: string;
}

export interface PaperSummary {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  summary: string;
  category: string;
  badge: string | null;
  tags: string[];
  authors: string[];
  status: PaperStatus;
  readingTimeMinutes: number;
  featured: boolean;
  hasBenchmarks: boolean;
  benchmarkStatus: PaperBenchmarkStatus | null;
  publishedAt: string | null;
  updatedAt: string;
}

export interface PaperDetail extends PaperSummary {
  bodyMarkdown: string;
  benchmarks: PaperBenchmarksBlock | null;
  createdAt: string;
}

export class PapersApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'PapersApiError';
    this.status = status;
  }
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { error?: { message?: string }; message?: string };
    return payload.error?.message || payload.message || `Erro HTTP ${response.status}`;
  } catch {
    return `Erro HTTP ${response.status}`;
  }
}

export async function fetchPapers(apiUrl: string, signal?: AbortSignal): Promise<PaperSummary[]> {
  const response = await fetch(`${apiUrl.replace(/\/$/, '')}/v1/papers`, {
    headers: { accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new PapersApiError(await parseErrorMessage(response), response.status);
  }

  const payload = (await response.json()) as { papers?: PaperSummary[] };
  return Array.isArray(payload.papers) ? payload.papers : [];
}

export async function fetchPaperBySlug(apiUrl: string, slug: string, signal?: AbortSignal): Promise<PaperDetail> {
  const response = await fetch(`${apiUrl.replace(/\/$/, '')}/v1/papers/${encodeURIComponent(slug)}`, {
    headers: { accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new PapersApiError(await parseErrorMessage(response), response.status);
  }

  const payload = (await response.json()) as { paper?: PaperDetail };
  if (!payload.paper) {
    throw new PapersApiError('Paper não encontrado na resposta da API.', 404);
  }
  return payload.paper;
}

export function formatPaperDate(isoDate: string | null): string {
  if (!isoDate) return 'Rascunho';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return 'Rascunho';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
}
