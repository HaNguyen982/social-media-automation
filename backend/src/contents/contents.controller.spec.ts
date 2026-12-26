import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { ContentsController } from './contents.controller';
import { ContentsService } from './contents.service';
import { ArticleGenerationService } from './article-generation.service';

describe('ContentsController', () => {
  let controller: ContentsController;
  const articleGeneration = { generate: jest.fn(), imageArtifact: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentsController],
      providers: [
        { provide: ContentsService, useValue: {} },
        { provide: ArticleGenerationService, useValue: articleGeneration },
        { provide: ConfigService, useValue: { get: () => undefined } },
      ],
    }).compile();
    controller = module.get<ContentsController>(ContentsController);
  });

  it('should be defined', () => { expect(controller).toBeDefined(); });

  it('returns the article generation service result', async () => {
    articleGeneration.generate.mockResolvedValue({ _id: 'id', imageUrl: '/api/contents/id/image' });
    await expect(controller.generateArticle({ topic: 'Walking' } as any)).resolves.toMatchObject({ imageUrl: '/api/contents/id/image' });
    expect(articleGeneration.generate).toHaveBeenCalledWith({ topic: 'Walking' });
  });

  it('serves verified image bytes with private cache and nosniff headers', async () => {
    const buffer = Buffer.from('image bytes');
    articleGeneration.imageArtifact.mockResolvedValue({ buffer, mimeType: 'image/jpeg' });
    const headers: Record<string, string> = {};
    const response = { set: (values: Record<string, string>) => Object.assign(headers, values), end: jest.fn() };
    await controller.image('id', response as any);
    expect(headers).toEqual({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    expect(response.end).toHaveBeenCalledWith(buffer);
  });
});
