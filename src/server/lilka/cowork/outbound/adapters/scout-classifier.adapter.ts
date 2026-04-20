import { Injectable } from '@nestjs/common';
import { generateObject } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { EnvAdapter } from '@/server/shared/infrastructure/env/env.adapter';
import { AiPort } from '@/server/shared/ports/ai.port';
import { ScoutClassifierContract } from '../../domain/contracts/scout-classifier.contract';
import type { ClassificationResult, FileMeta } from '../../domain/types/cowork.types';

// WTF: env-driven Scout config — sem dependência do banco. Para usar em prod
// defina SCOUT_PROVIDER (ex: openai), SCOUT_MODEL_NAME (ex: gpt-4o-mini),
// SCOUT_API_KEY e (opcional) SCOUT_BASE_URL. Sem env, retorna fallback heurístico.
const SCOUT_SYSTEM_PROMPT = `Você é o Scout, classificador de arquivos para um Finder com IA.
Para cada arquivo, sugira uma pasta destino curta (ex.: "Finanças / 2026", "Fotos / abril",
"Trabalho / Contratos", "Reuniões / abril", "Screenshots · arquivar", "Duplicado · remover",
"Docs pessoais", "Notas / abril", "Design / assets", "Trabalho / Dados", "Extrair ou remover").
Inclua um kind curto ("pdf", "img", "doc", "code", "audio", "video", "data" ou outro)
e uma confiança entre 0 e 1. Reason em uma frase curta em pt-BR.`;

const ClassificationResponseSchema = z.object({
  results: z.array(
    z.object({
      path: z.string(),
      suggested: z.string(),
      confidence: z.number().min(0).max(1),
      kind: z.string().optional(),
      reason: z.string().optional(),
    }),
  ),
});

@Injectable()
export class ScoutClassifierAdapter extends ScoutClassifierContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly aiPort: AiPort,
    private readonly env: EnvAdapter,
  ) {
    super();
  }

  async classify(files: FileMeta[]): Promise<ClassificationResult[]> {
    if (files.length === 0) return [];

    const config = this.readConfig();
    if (!config) {
      this.logger.warn('Scout env not configured, returning heuristic classification fallback');
      return files.map((file) => this.heuristicFallback(file));
    }

    try {
      const model = this.aiPort.getModelInstance({
        name: config.modelName,
        provider: { name: config.providerName, apiKey: config.apiKey, baseUrl: config.baseUrl },
      });

      const { object } = await generateObject({
        model,
        system: SCOUT_SYSTEM_PROMPT,
        schema: ClassificationResponseSchema,
        prompt: this.buildUserPrompt(files),
      });

      const byPath = new Map(object.results.map((entry) => [entry.path, entry]));
      return files.map((file) => {
        const match = byPath.get(file.path);
        if (!match) return this.heuristicFallback(file);
        return {
          path: file.path,
          classification: {
            suggested: match.suggested,
            confidence: match.confidence,
            kind: match.kind,
            reason: match.reason,
          },
        };
      });
    } catch (error) {
      this.logger.error(`Scout classification failed, falling back: ${error instanceof Error ? error.message : String(error)}`);
      return files.map((file) => this.heuristicFallback(file));
    }
  }

  private readConfig(): { providerName: string; modelName: string; apiKey: string; baseUrl: string } | null {
    const providerName = this.env.getOrDefault('SCOUT_PROVIDER', '');
    const modelName = this.env.getOrDefault('SCOUT_MODEL_NAME', '');
    const apiKey = this.env.getOrDefault('SCOUT_API_KEY', '');
    const baseUrl = this.env.getOrDefault('SCOUT_BASE_URL', '');
    if (!providerName || !modelName || !apiKey) return null;
    return { providerName, modelName, apiKey, baseUrl };
  }

  private buildUserPrompt(files: FileMeta[]): string {
    const list = files
      .map((file, idx) => `${idx + 1}. path=${file.path} name=${file.name} mime=${file.mimeHint ?? 'unknown'} size=${file.size ?? 0}`)
      .join('\n');
    return `Classifique cada arquivo abaixo. Retorne UM resultado por arquivo, no mesmo path:\n${list}`;
  }

  private heuristicFallback(file: FileMeta): ClassificationResult {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const kind = this.kindFromExt(ext);
    const suggested = this.suggestedFromKind(kind, file.name);
    return {
      path: file.path,
      classification: { suggested, confidence: 0.4, kind, reason: 'fallback heurístico' },
    };
  }

  private kindFromExt(ext: string): string {
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic'].includes(ext)) return 'img';
    if (['pdf'].includes(ext)) return 'pdf';
    if (['doc', 'docx', 'odt', 'rtf', 'md', 'txt'].includes(ext)) return 'doc';
    if (['mp3', 'wav', 'ogg', 'flac', 'm4a'].includes(ext)) return 'audio';
    if (['mp4', 'mov', 'mkv', 'webm'].includes(ext)) return 'video';
    if (['csv', 'json', 'xlsx', 'xls', 'parquet'].includes(ext)) return 'data';
    if (['ts', 'tsx', 'js', 'jsx', 'py', 'go', 'rs', 'java'].includes(ext)) return 'code';
    return 'other';
  }

  private suggestedFromKind(kind: string, name: string): string {
    const lower = name.toLowerCase();
    if (lower.includes('screenshot') || lower.startsWith('screen ')) return 'Screenshots · arquivar';
    if (lower.includes('recibo') || lower.includes('receipt') || lower.includes('nota fiscal')) return 'Finanças / 2026';
    if (kind === 'img') return 'Fotos / abril';
    if (kind === 'pdf') return 'Docs pessoais';
    if (kind === 'doc') return 'Notas / abril';
    if (kind === 'audio') return 'Reuniões / abril';
    if (kind === 'video') return 'Reuniões / abril';
    if (kind === 'data') return 'Trabalho / Dados';
    if (kind === 'code') return 'Trabalho / Contratos';
    return 'Extrair ou remover';
  }
}
