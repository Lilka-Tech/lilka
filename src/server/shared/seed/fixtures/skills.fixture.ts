import type { CreateSkillInput } from '@/server/lilka/skills/domain/dtos/skill.dto';

/**
 * Fixture de skills do seed demo.
 *
 * Shape alinhado com `SkillDto.CreateInput` — apenas `name` e `description`
 * são aceitos hoje pelo `CreateSkillUseCase`. Campos como `promptTemplate`
 * estão marcados `@deprecated` e seriam ignorados, então ficam fora do
 * fixture.
 */
export type SkillFixture = CreateSkillInput;

export const SKILL_FIXTURES: SkillFixture[] = [
  {
    name: 'Tone Professional',
    description: 'Ajusta o tom da saída para formal, corporativo, objetivo.',
  },
  {
    name: 'Output JSON',
    description: 'Força a saída em JSON válido, estrutura padronizada, sem markdown.',
  },
  {
    name: 'Summary Formatter',
    description: 'Estrutura respostas em resumo + bullets + conclusão.',
  },
  {
    name: 'Tech Persona',
    description: 'Persona de engenheiro sênior — direto, pragmático, com exemplos de código.',
  },
];
