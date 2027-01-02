import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CreatePaperInputSchema, ListPapersQuerySchema, PaperSlugSchema, UpdatePaperInputSchema } from '../../domain/dtos/paper.commands';
import { PaperService } from '../../domain/services/paper.service';
import { isPaperLocalMode } from '../../domain/services/paper-runtime.config';
import { LocalPaperWriteGuard, PublicPaperReadGuard } from '../guards/papers.guards';

@Controller('v1/papers')
export class PapersController {
  constructor(private readonly papers: PaperService) {}

  @Get()
  @UseGuards(PublicPaperReadGuard)
  async list(@Query() query: Record<string, unknown>) {
    const parsed = ListPapersQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((issue) => issue.message).join('; '));
    }

    const includeDrafts = parsed.data.includeDrafts && isPaperLocalMode();
    const papers = await this.papers.listPapers({
      includeDrafts,
      locale: parsed.data.locale,
      category: parsed.data.category,
      tag: parsed.data.tag,
    });
    return { papers };
  }

  @Get(':slug')
  @UseGuards(PublicPaperReadGuard)
  async getBySlug(@Param('slug') rawSlug: string, @Query('includeDrafts') rawIncludeDrafts?: string) {
    const slug = this.parseSlug(rawSlug);
    const includeDrafts = rawIncludeDrafts === 'true' && isPaperLocalMode();
    const paper = await this.papers.getPaperBySlug(slug, { includeDrafts });
    return { paper };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(LocalPaperWriteGuard)
  async create(@Body() body: unknown) {
    const parsed = CreatePaperInputSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; '));
    }
    const paper = await this.papers.createPaper(parsed.data);
    return { paper };
  }

  @Patch(':slug')
  @UseGuards(LocalPaperWriteGuard)
  async update(@Param('slug') rawSlug: string, @Body() body: unknown) {
    const slug = this.parseSlug(rawSlug);
    const parsed = UpdatePaperInputSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; '));
    }
    const paper = await this.papers.updatePaper(slug, parsed.data);
    return { paper };
  }

  @Delete(':slug')
  @UseGuards(LocalPaperWriteGuard)
  async remove(@Param('slug') rawSlug: string) {
    const slug = this.parseSlug(rawSlug);
    return this.papers.deletePaper(slug);
  }

  private parseSlug(rawSlug: string): string {
    const parsed = PaperSlugSchema.safeParse(rawSlug);
    if (!parsed.success) {
      throw new BadRequestException('Invalid paper slug.');
    }
    return parsed.data;
  }
}
