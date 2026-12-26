
import { Module } from '@nestjs/common';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { MongooseModule } from '@nestjs/mongoose';

import { ContentsController } from './contents.controller';
import { ContentsService } from './contents.service';
import { Content, ContentSchema } from './schemas/content.schema';
import { InternalApiKeyGuard } from '../auth/internal-api-key.guard';
import { MedicalReviewerGuard } from '../auth/medical-reviewer.guard';
import { GenerationModule } from '../generation/generation.module';
import { ArticleGenerationService } from './article-generation.service';

@Module({
  imports: [
    KnowledgeModule,
    GenerationModule,
    MongooseModule.forFeature([
      { name: Content.name, schema: ContentSchema },
    ]),
  ],
  controllers: [ContentsController],
  providers: [ContentsService, ArticleGenerationService, InternalApiKeyGuard, MedicalReviewerGuard],
  exports: [ContentsService],
})
export class ContentsModule { }
