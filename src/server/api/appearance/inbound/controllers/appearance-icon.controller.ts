import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { MarketplaceAppearanceIconPayloadSchema } from '../../domain/dtos/marketplace-appearance.dto';
import { GetAppearanceIconUseCase } from '../../domain/use-cases/get-appearance-icon.use-case';
import { PublishAppearanceIconUseCase } from '../../domain/use-cases/publish-appearance-icon.use-case';

@Controller('appearance-icons')
export class AppearanceIconController {
  constructor(
    private readonly publishAppearanceIconUseCase: PublishAppearanceIconUseCase,
    private readonly getAppearanceIconUseCase: GetAppearanceIconUseCase,
  ) {}

  @Post()
  publishAppearanceIcon(@Body() body: unknown) {
    return this.publishAppearanceIconUseCase.execute(MarketplaceAppearanceIconPayloadSchema.parse(body));
  }

  @Get(':marketplaceId')
  getAppearanceIcon(@Param('marketplaceId') marketplaceId: string) {
    return this.getAppearanceIconUseCase.execute(marketplaceId);
  }
}
