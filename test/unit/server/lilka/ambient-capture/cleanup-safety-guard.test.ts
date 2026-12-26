import { describe, expect, it } from 'bun:test';
import { evaluateCleanupRejection, tidyCleanupOutput } from '@/server/lilka/ambient-capture/domain/cleanup/cleanup-safety-guard';
import { applyVocabularyAndReplacements, stripSafeFillers } from '@/server/lilka/ambient-capture/domain/cleanup/deterministic-cleanup';

describe('CleanupSafetyGuard (PT-BR + EN)', () => {
  it('accepts clean punctuation, technical casing, and explicit PT-BR / EN self-corrections', () => {
    expect(evaluateCleanupRejection('vamos usar type orm no lilka', 'Vamos usar TypeORM no Lilka.')).toBeNull();
    expect(evaluateCleanupRejection('reunião terça, não espera, quarta às 10h', 'Reunião quarta às 10h.')).toBeNull();
    expect(evaluateCleanupRejection('manda pro João, quer dizer, pro Pedro', 'Manda pro Pedro.')).toBeNull();
    expect(evaluateCleanupRejection('let us ship on tuesday, no wait, wednesday', 'Let us ship on Wednesday.')).toBeNull();
  });

  it('rejects digit mutations', () => {
    expect(evaluateCleanupRejection('o limite é R$ 500 por mês', 'O limite é R$ 5000 por mês.')).toBe('number_changed');
    expect(evaluateCleanupRejection('port 3000 is open', 'Port 3001 is open.')).toBe('number_changed');
  });

  it('rejects negation flips in both Portuguese and English', () => {
    expect(evaluateCleanupRejection('não apague a tabela de usuários', 'Apague a tabela de usuários.')).toBe('negation_changed');
    expect(evaluateCleanupRejection('nunca faça deploy na sexta', 'Faça deploy na sexta.')).toBe('negation_changed');
    expect(evaluateCleanupRejection("don't delete the production database", 'Delete the production database.')).toBe('negation_changed');
  });

  it('rejects assistant replies and conversational preambles', () => {
    expect(evaluateCleanupRejection('qual a porta do servidor local', 'Claro, a porta do servidor local é 3000.')).not.toBeNull();
    expect(
      evaluateCleanupRejection(
        'precisamos enviar o relatório consolidado de vendas para toda a diretoria ainda hoje',
        'Texto corrigido: precisamos enviar o relatório consolidado de vendas para toda a diretoria ainda hoje',
      ),
    ).toBe('started_with_preamble');
    expect(
      evaluateCleanupRejection(
        'we should deploy the background worker right after the integration tests pass cleanly',
        'Cleaned text: we should deploy the background worker right after the integration tests pass cleanly',
      ),
    ).toBe('started_with_preamble');
    expect(evaluateCleanupRejection('posso apagar o cache?', 'Sim, pode apagar o cache com segurança.')).not.toBeNull();
  });

  it('rejects silent truncation and large hallucinated expansions', () => {
    const longInput =
      'precisamos revisar a arquitetura de captura de áudio do macOS para garantir que o process tap isole apenas a janela da reunião selecionada pelo usuário';
    expect(evaluateCleanupRejection(longInput, 'Precisamos revisar a arquitetura.')).toBe('dropped_most_of_transcript');
    expect(
      evaluateCleanupRejection(
        'revisar pull request hoje',
        'Revisar pull request hoje e também criar testes de carga, pipeline Jenkins, documentação completa e deploy em produção imediatamente.',
      ),
    ).not.toBeNull();
  });

  it('tidies outer quotes and whitespace cleanly', () => {
    expect(tidyCleanupOutput('  "Texto limpo aqui."  ')).toBe('Texto limpo aqui.');
    expect(tidyCleanupOutput('\u201cTexto limpo\u201d')).toBe('Texto limpo');
  });
});

describe('Deterministic pre-cleanup (PT-BR safe)', () => {
  it('preserves valid Portuguese indefinite article "um" while removing unambiguous hesitations', () => {
    expect(stripSafeFillers('ãh, preciso de um relatório e humm, um resumo', 'pt-BR')).toBe('preciso de um relatório e um resumo');
    expect(stripSafeFillers('um, we need a report, uh, right now', 'en')).toBe('we need a report, right now');
  });

  it('applies vocabulary aliases, exact casing, and literal replacements', () => {
    const out = applyVocabularyAndReplacements('ãh, abre o liuca com taipe orm e faz deploy em prd', {
      removeFillerWords: true,
      language: 'pt',
      vocabulary: [
        { term: 'Lilka', soundsLike: ['liuca'] },
        { term: 'TypeORM', soundsLike: ['taipe orm'] },
      ],
      replacements: [{ from: 'prd', to: 'produção', caseSensitive: false }],
    });
    expect(out).toBe('abre o Lilka com TypeORM e faz deploy em produção');
  });
});
