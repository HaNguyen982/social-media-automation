
import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Query,
  Req,
  UseGuards,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { ContentsService } from './contents.service';

import { ContentStatus } from './schemas/content.schema';

import {
  CreateContentDto,
  ReviewContentDto,
  PublishContentDto,
  MarkReconciliationDto,
  ContentRevisionDto,
  VerifyMedicalContentDto,
} from './dto/create-content.dto';

import { InternalApiKeyGuard } from '../auth/internal-api-key.guard';
import { MedicalReviewerGuard } from '../auth/medical-reviewer.guard';
import type { MedicalReviewerRequest } from '../auth/medical-reviewer.guard';
import { ArticleGenerationService } from './article-generation.service';
import { GenerateArticleDto } from './dto/generate-article.dto';

@Controller('api/contents')
export class ContentsController {
  constructor(
    private readonly contentsService: ContentsService,
    private readonly articleGeneration: ArticleGenerationService,
  ) { }

  @UseGuards(InternalApiKeyGuard)
  @Post('generate-article')
  generateArticle(@Body() dto: GenerateArticleDto) { return this.articleGeneration.generate(dto); }

  @UseGuards(InternalApiKeyGuard)
  @Get(':id/image')
  async image(@Param('id') id: string, @Res() response: Response) {
    const artifact = await this.articleGeneration.imageArtifact(id);
    response.set({ 'Content-Type': artifact.mimeType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(artifact.buffer);
  }

  @UseGuards(InternalApiKeyGuard)
  @Post()
  create(@Body() dto: CreateContentDto) {
    return this.contentsService.create(dto);
  }

  @Get()
  findAll(@Query('status') status?: ContentStatus) {
    return this.contentsService.findAll(status);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.contentsService.findOne(id);
  }

  @UseGuards(InternalApiKeyGuard)
  @Patch(':id/approve')
  approve(
    @Param('id') id: string,
    @Body() reviewDto: ReviewContentDto,
  ) {
    return this.contentsService.approve(id, reviewDto);
  }

  @UseGuards(InternalApiKeyGuard)
  @Patch(':id/reject')
  reject(
    @Param('id') id: string,
    @Body() reviewDto: ReviewContentDto,
  ) {
    return this.contentsService.reject(id, reviewDto);
  }

  @UseGuards(InternalApiKeyGuard)
  @Patch(':id/claim-publishing')
  claimForPublishing(@Param('id') id: string, @Body() dto: ContentRevisionDto) {
    return this.contentsService.claimForPublishing(id, dto.contentRevision);
  }

  @UseGuards(InternalApiKeyGuard, MedicalReviewerGuard)
  @Post('medical-reviewer/session')
  medicalReviewerSession(@Req() request: MedicalReviewerRequest) {
    return { reviewerId: request.medicalReviewerId };
  }

  @UseGuards(InternalApiKeyGuard, MedicalReviewerGuard)
  @Patch(':id/medical-verification')
  verifyMedicalContent(
    @Param('id') id: string,
    @Body() dto: VerifyMedicalContentDto,
    @Req() request: MedicalReviewerRequest,
  ) {
    return this.contentsService.verifyMedicalContent(id, dto, request.medicalReviewerId);
  }

  @UseGuards(InternalApiKeyGuard)
  @Patch(':id/publish')
  publish(
    @Param('id') id: string,
    @Body() publishDto: PublishContentDto,
  ) {
    return this.contentsService.publish(id, publishDto);
  }

  @UseGuards(InternalApiKeyGuard)
  @Patch(':id/mark-manual-review')
  markManualReview(
    @Param('id') id: string,
    @Body() dto: MarkReconciliationDto,
  ) {
    return this.contentsService.markNeedsManualReview(id, dto);
  }
}
