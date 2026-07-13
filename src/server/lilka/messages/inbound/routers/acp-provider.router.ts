import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Router } from 'nestjs-trpc';
import { AcpStreamAdapter } from '../../outbound/adapters/acp-stream.adapter';
import type { AcpDiscoveryResultResponse, DiscoverAcpOptionsInput } from '../dtos/acp-provider.dto';
import { AcpDiscoveryResultResponseSchema, DiscoverAcpOptionsSchema } from '../dtos/acp-provider.dto';

/**
 * Exposes ACP-own dynamic option discovery (mode/model/etc, via the `initialize` +
 * `session/new` handshake) to the agent edit screen. Never consumed from the chat/use surface —
 * see `AgentPicker`/`ChatComposer`, which only ever receive `{id, name, description, emoji}`.
 */
@Router()
export class AcpProviderRouter {
  constructor(
    @InjectPinoLogger(AcpProviderRouter.name)
    private readonly logger: PinoLogger,
    private readonly acpStream: AcpStreamAdapter,
  ) {}

  @Mutation({
    input: DiscoverAcpOptionsSchema,
    output: AcpDiscoveryResultResponseSchema,
  })
  async discoverOptions(@Input() data: DiscoverAcpOptionsInput): Promise<AcpDiscoveryResultResponse> {
    this.logger.info(`Discovering ACP options for command "${data.acpCommand}"`);

    const result = await this.acpStream.discoverOptions(data);

    this.logger.info(
      `Discovered ACP options: ${JSON.stringify({ ok: result.ok, configOptions: result.configOptions.length, hasModes: Boolean(result.modes) })}`,
    );
    return result;
  }
}
