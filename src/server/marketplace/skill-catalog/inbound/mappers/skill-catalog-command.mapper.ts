import type { PublishSkillCommand } from '../../domain/dtos/publish-skill.command';
import type { PublishSkillInput } from '../dtos/skill-catalog.dto';

export function toPublishSkillCommand(input: PublishSkillInput): PublishSkillCommand {
  return {
    name: input.name,
    description: input.description,
    files: input.files.map((file) => ({ path: file.path, content: file.content })),
    scripts: input.scripts.map((script) => ({ name: script.name, description: script.description, args: script.args })),
    version: input.version,
    price: input.price,
    currency: input.currency,
    tags: input.tags,
  };
}
