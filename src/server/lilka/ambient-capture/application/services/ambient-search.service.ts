import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import { RecordingRepository } from '@/server/lilka/recordings/domain/repositories/recording.repository';
import { AmbientCaptureRepository } from '../../domain/repositories/ambient-capture.repository';

export interface AmbientSearchHit {
  kind: 'meeting' | 'capture' | 'handoff';
  id: string;
  projectId: string | null;
  title: string;
  snippet: string;
  score: number;
  bundlePath: string;
  createdAt: string;
}

interface SearchableDoc {
  kind: 'meeting' | 'capture' | 'handoff';
  id: string;
  projectId: string | null;
  title: string;
  body: string;
  bundlePath: string;
  createdAt: string;
  lexical: number;
  snippet: string;
}

function normalizeForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

function tokenizeQuery(query: string): string[] {
  return normalizeForSearch(query)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2);
}

function countOccurrences(haystack: string, token: string): number {
  let cursor = haystack.indexOf(token);
  let count = 0;
  while (cursor !== -1 && count < 10) {
    count += 1;
    cursor = haystack.indexOf(token, cursor + token.length);
  }
  return count;
}

function lexicalScore(tokens: readonly string[], haystack: string): { score: number; snippet: string } {
  if (tokens.length === 0 || !haystack.trim()) return { score: 0, snippet: '' };
  const norm = normalizeForSearch(haystack);
  let matchedTerms = 0;
  let totalHits = 0;
  let firstHitIndex = -1;

  for (const token of tokens) {
    const idx = norm.indexOf(token);
    if (idx === -1) continue;
    matchedTerms += 1;
    if (firstHitIndex === -1 || idx < firstHitIndex) firstHitIndex = idx;
    totalHits += countOccurrences(norm, token);
  }
  if (matchedTerms === 0) return { score: 0, snippet: '' };
  const score = (matchedTerms / tokens.length) * 0.7 + Math.min(1, totalHits / (tokens.length * 4)) * 0.3;
  const start = Math.max(0, firstHitIndex - 80);
  const snippet = haystack
    .slice(start, start + 240)
    .replace(/\s+/g, ' ')
    .trim();
  return { score, snippet };
}

function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    magA += va * va;
    magB += vb * vb;
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom > 0 ? dot / denom : 0;
}

function rankSearchDocs(docs: readonly SearchableDoc[], semanticScores: readonly number[], limit: number): AmbientSearchHit[] {
  const hasSemantic = semanticScores.length > 0;
  return docs
    .map((doc, idx): AmbientSearchHit => {
      const sem = semanticScores[idx] ?? 0;
      const score = hasSemantic ? doc.lexical * 0.65 + Math.max(0, sem) * 0.35 : doc.lexical;
      return {
        kind: doc.kind,
        id: doc.id,
        projectId: doc.projectId,
        title: doc.title,
        snippet: doc.snippet,
        score,
        bundlePath: doc.bundlePath,
        createdAt: doc.createdAt,
      };
    })
    .filter((hit) => hit.score > 0.05)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

@Injectable()
export class AmbientSearchService {
  constructor(
    private readonly captureRepository: AmbientCaptureRepository,
    private readonly recordingRepository: RecordingRepository,
    private readonly contextFactory: DotAgentsRuntimeContextFactory,
  ) {}

  async search(options: {
    query: string;
    projectId?: string | null;
    scope?: 'all' | 'meetings' | 'captures' | 'handoff';
    limit?: number;
  }): Promise<AmbientSearchHit[]> {
    const tokens = tokenizeQuery(options.query);
    if (tokens.length === 0) return [];
    const limit = Math.min(Math.max(options.limit ?? 12, 1), 50);
    const docs = await this.collectDocsForScope(options.scope ?? 'all', options.projectId ?? null, tokens);
    const semanticScores = await this.computeOptionalSemanticBoost(
      options.query,
      docs.slice(0, 30).map((d) => `${d.title}\n${d.body.slice(0, 1500)}`),
    );
    return rankSearchDocs(docs, semanticScores, limit);
  }

  private async collectDocsForScope(
    scope: 'all' | 'meetings' | 'captures' | 'handoff',
    projectId: string | null,
    tokens: readonly string[],
  ): Promise<SearchableDoc[]> {
    const [captureDocs, meetingDocs, handoffDocs] = await Promise.all([
      scope === 'all' || scope === 'captures' ? this.collectCaptureDocs(tokens) : Promise.resolve([]),
      (scope === 'all' || scope === 'meetings') && projectId ? this.collectMeetingDocs(projectId, tokens) : Promise.resolve([]),
      scope === 'all' || scope === 'handoff' ? this.collectHandoffDocs(tokens) : Promise.resolve([]),
    ]);
    return [...captureDocs, ...meetingDocs, ...handoffDocs];
  }

  private async collectCaptureDocs(tokens: readonly string[]): Promise<SearchableDoc[]> {
    const captures = await this.captureRepository.listCaptures(100);
    return captures.map((cap) => {
      const body = [cap.title, cap.transcriptText, cap.summaryMarkdown, cap.imageAnalysis ?? '', cap.videoAnalysis ?? ''].join('\n');
      const lex = lexicalScore(tokens, body);
      return {
        kind: 'capture',
        id: cap.id,
        projectId: null,
        title: cap.title,
        body,
        bundlePath: cap.bundlePath,
        createdAt: cap.createdAt.toISOString(),
        lexical: lex.score,
        snippet: lex.snippet || cap.transcriptText.slice(0, 200),
      };
    });
  }

  private async collectMeetingDocs(projectId: string, tokens: readonly string[]): Promise<SearchableDoc[]> {
    const recordings = await this.recordingRepository.findByProjectId(projectId);
    const meetings = recordings.filter((rec) => rec.kind === 'meeting' || Boolean(rec.bundleDir));
    return Promise.all(
      meetings.map(async (rec): Promise<SearchableDoc> => {
        const transcript = rec.bundleDir ? await readFile(join(rec.bundleDir, 'transcript.md'), 'utf8').catch(() => '') : '';
        const notes = rec.bundleDir ? await readFile(join(rec.bundleDir, 'notes.md'), 'utf8').catch(() => '') : '';
        const body = [rec.name, rec.summary ?? '', notes, transcript].join('\n');
        const lex = lexicalScore(tokens, body);
        return {
          kind: 'meeting',
          id: rec.id,
          projectId: rec.projectId,
          title: rec.name,
          body,
          bundlePath: rec.bundleDir ?? '',
          createdAt: rec.createdAt.toISOString(),
          lexical: lex.score,
          snippet: lex.snippet || (rec.summary ?? '').slice(0, 200),
        };
      }),
    );
  }

  private async collectHandoffDocs(tokens: readonly string[]): Promise<SearchableDoc[]> {
    const loader = this.captureRepository.listHandoffSessionsForSearch;
    if (typeof loader !== 'function') return [];
    const rows = await loader.call(this.captureRepository, 100);
    return rows.map((row) => {
      const title = row.title || 'Handoff';
      const summary = row.transcriptSummary ?? '';
      const body = [title, row.topologyId ?? '', summary].join('\n');
      const lex = lexicalScore(tokens, body);
      return {
        kind: 'handoff',
        id: row.id,
        projectId: null,
        title,
        body,
        bundlePath: '',
        createdAt: row.startedAt ? new Date(row.startedAt).toISOString() : new Date().toISOString(),
        lexical: lex.score,
        snippet: lex.snippet || summary.slice(0, 200),
      };
    });
  }

  private async computeOptionalSemanticBoost(query: string, texts: readonly string[]): Promise<number[]> {
    if (texts.length === 0) return [];
    const embedder = await this.contextFactory.resolveGlobalEmbeddingsClient(AbortSignal.timeout(10_000)).catch(() => null);
    if (!embedder) return [];
    try {
      const [queryRes, docsRes] = await Promise.all([embedder.embed([query], { mode: 'query' }), embedder.embed(texts, { mode: 'passage' })]);
      const queryVec = queryRes.vectors[0];
      if (!queryVec || docsRes.vectors.length !== texts.length) return [];
      return docsRes.vectors.map((vec) => cosineSimilarity(queryVec, vec));
    } catch {
      return [];
    }
  }
}
