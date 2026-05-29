import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { MarketplaceAppearanceThemePayloadSchema } from '../../domain/dtos/marketplace-appearance.dto';
import { GetAppearanceThemeUseCase } from '../../domain/use-cases/get-appearance-theme.use-case';
import { PublishAppearanceThemeUseCase } from '../../domain/use-cases/publish-appearance-theme.use-case';

@Controller('appearance-themes')
export class AppearanceThemeController {
  constructor(
    private readonly publishAppearanceThemeUseCase: PublishAppearanceThemeUseCase,
    private readonly getAppearanceThemeUseCase: GetAppearanceThemeUseCase,
  ) {}

  @Post()
  publishAppearanceTheme(@Body() body: unknown) {
    return this.publishAppearanceThemeUseCase.execute(MarketplaceAppearanceThemePayloadSchema.parse(body));
  }

  @Get(':marketplaceId')
  getAppearanceTheme(@Param('marketplaceId') marketplaceId: string) {
    return this.getAppearanceThemeUseCase.execute(marketplaceId);
  }
}
