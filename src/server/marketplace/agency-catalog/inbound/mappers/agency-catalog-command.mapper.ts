import type { PublishAgencyCommand } from '../../domain/dtos/publish-agency.command';
import type { PublishAgencyInput } from '../dtos/agency-catalog.dto';

export function toPublishAgencyCommand(input: PublishAgencyInput): PublishAgencyCommand {
  return {
    type: input.type,
    name: input.name,
    description: input.description,
    packageJson: input.packageJson,
    version: input.version,
    price: input.price,
    currency: input.currency,
    tags: input.tags,
  };
}
