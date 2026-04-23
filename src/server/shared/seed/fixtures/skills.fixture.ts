import type { CreateSkillInput } from '@/server/lilka/skills/domain/dtos/skill.dto';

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
