import { Injectable } from '@nestjs/common';
import { generateObject } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { EnvAdapter } from '@/server/shared/infrastructure/env/env.adapter';
import { AiPort } from '@/server/shared/ports/ai.port';
import { ScoutClassifierContract } from '../../domain/contracts/scout-classifier.contract';
import type { ClassificationResult, FileMeta } from '../../domain/types/cowork.types';

/**
 * Tier-0 pipeline (2026-04-21): deterministic rules FIRST (regex/keyword),
 * LLM fallback only when the rule-based confidence falls below the floor.
 * Keeps the happy path free of API calls and non-determinism; the LLM is
 * reserved for genuinely ambiguous files. Env-driven config for the LLM
 * side; without SCOUT_* env vars, the adapter degrades to rules-only.
 *
 * Not yet implemented (documented follow-up):
 *  - Background scheduler (tier-0 says "background por padrão, on-demand
 *    apenas para debug") — needs BullMQ or node-cron
 *  - Per-workspace last_seen_cursor for "arquivos novos" detection
 */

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

const CONFIDENCE_FLOOR = 0.6;

/**
 * Stateless helper for extension matching inside the rule table. Kept as a
 * class (instead of a loose function) to satisfy the "everything is an
 * object" backend convention.
 */
class ScoutFileExtensions {
  static has(file: FileMeta, exts: string[]): boolean {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    return exts.includes(ext);
  }
}

/**
 * Regex/keyword table — first-match wins, so order matters.
 *
 * Precedence policy:
 *   1. Name-keyword rules (recibo, contrato, fatura, screenshot) vêm antes
 *      porque `recibo-screenshot.mp4` deve ir para Recibos, não Vídeo.
 *      O sinal semântico vence o sinal de formato.
 *   2. Extension/pattern rules são o fallback.
 *
 * Ao adicionar nova regra: coloque no slot que reflete essa política. Não
 * há tie-break por confidence — o primeiro test positivo vence. Se for
 * sinal forte, ponha antes das regras por extensão.
 */
const RULES: Array<{
  test: (file: FileMeta) => boolean;
  suggested: string;
  kind: string;
  confidence: number;
  reason: string;
}> = [
  {
    test: (f) => /\brecibo[s]?\b|\breceipt[s]?\b|\bnota[\s-]?fiscal/i.test(f.name),
    suggested: 'Finanças / Recibos',
    kind: 'Recibos',
    confidence: 0.95,
    reason: 'keyword recibo/receipt/nota fiscal no nome',
  },
  {
    test: (f) => /\bcontrato[s]?\b|\bcontract[s]?\b|\bMSA\b|\bNDA\b/i.test(f.name),
    suggested: 'Trabalho / Contratos',
    kind: 'Contratos',
    confidence: 0.9,
    reason: 'keyword contrato/contract/MSA/NDA no nome',
  },
  {
    test: (f) => /\bfatura[s]?\b|\binvoice[s]?\b/i.test(f.name),
    suggested: 'Finanças / Faturas',
    kind: 'Faturas',
    confidence: 0.9,
    reason: 'keyword fatura/invoice no nome',
  },
  {
    test: (f) => /screenshot|screen[\s-]shot|captura[\s-]de[\s-]tela/i.test(f.name),
    suggested: 'Screenshots · arquivar',
    kind: 'Screenshots',
    confidence: 0.9,
    reason: 'padrão de nome de screenshot',
  },
  {
    test: (f) => /^IMG_\d+|^DSC\d+|^DCIM/i.test(f.name) || ScoutFileExtensions.has(f, ['heic']),
    suggested: 'Fotos / Biblioteca',
    kind: 'Fotos',
    confidence: 0.8,
    reason: 'padrão de nome/extensão de foto de câmera',
  },
  {
    test: (f) => ScoutFileExtensions.has(f, ['mp4', 'mov', 'mkv', 'webm']),
    suggested: 'Vídeos',
    kind: 'Vídeos',
    confidence: 0.7,
    reason: 'extensão de vídeo',
  },
  {
    test: (f) => ScoutFileExtensions.has(f, ['mp3', 'wav', 'ogg', 'flac', 'm4a']),
    suggested: 'Áudio',
    kind: 'Áudio',
    confidence: 0.7,
    reason: 'extensão de áudio',
  },
  {
    test: (f) => ScoutFileExtensions.has(f, ['csv', 'parquet', 'xlsx', 'xls']),
    suggested: 'Trabalho / Dados',
    kind: 'Dados',
    confidence: 0.75,
    reason: 'extensão de planilha/dataset',
  },
  {
    test: (f) => ScoutFileExtensions.has(f, ['ts', 'tsx', 'js', 'jsx', 'py', 'go', 'rs', 'java']),
    suggested: 'Código',
    kind: 'Código',
    confidence: 0.7,
    reason: 'extensão de código',
  },
];

@Injectable()
export class ScoutClassifierAdapter implements ScoutClassifierContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly aiPort: AiPort,
    private readonly env: EnvAdapter,
  ) {}

  async classify(files: FileMeta[]): Promise<ClassificationResult[]> {
    if (files.length === 0) return [];

    // Pass 1: deterministic rules. Anything above CONFIDENCE_FLOOR is kept.
    const ruleResults = files.map((file) => this.applyRules(file));
    const ambiguous = ruleResults
      .map((result, idx) => ({ result, file: files[idx] }))
      .filter(({ result }) => result.classification.confidence < CONFIDENCE_FLOOR)
      .map(({ file }) => file);

    if (ambiguous.length === 0) {
      this.logger.info(`completed via_rules_only count=${files.length}`);
      return ruleResults;
    }

    // Pass 2: LLM fallback for low-confidence entries only.
    const config = this.readConfig();
    if (!config) {
      this.logger.warn(`Scout LLM env missing; ${ambiguous.length} file(s) stay on rule fallback`);
      return ruleResults;
    }

    try {
      const llmResults = await this.classifyWithLlm(ambiguous, config);
      const byPath = new Map(llmResults.map((entry) => [entry.path, entry]));
      const merged = ruleResults.map(({ path, classification }) => {
        const override = byPath.get(path);
        if (!override) return { path, classification };
        // Only take the LLM answer when it's more confident than the rule.
        if (override.classification.confidence > classification.confidence) return override;
        return { path, classification };
      });
      this.logger.info(`completed rules=${files.length - ambiguous.length} llm=${ambiguous.length}`);
      return merged;
    } catch (error) {
      this.logger.error(`Scout LLM fallback failed, keeping rule results: ${error instanceof Error ? error.message : String(error)}`);
      return ruleResults;
    }
  }

  private applyRules(file: FileMeta): ClassificationResult {
    for (const rule of RULES) {
      if (rule.test(file)) {
        return {
          path: file.path,
          classification: {
            suggested: rule.suggested,
            confidence: rule.confidence,
            kind: rule.kind,
            reason: rule.reason,
          },
        };
      }
    }
    // No rule matched — low confidence defaulting, LLM will be consulted.
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    return {
      path: file.path,
      classification: {
        suggested: 'Extrair ou remover',
        confidence: 0.3,
        kind: ext || 'other',
        reason: 'nenhuma regra combinou',
      },
    };
  }

  private async classifyWithLlm(
    files: FileMeta[],
    config: { providerName: string; modelName: string; apiKey: string; baseUrl: string },
  ): Promise<ClassificationResult[]> {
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
      if (!match) {
        return this.applyRules(file);
      }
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
}
