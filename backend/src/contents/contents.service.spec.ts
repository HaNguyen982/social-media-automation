import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { KnowledgeService } from '../knowledge/knowledge.module';
import { ContentsService } from './contents.service';
import { Content } from './schemas/content.schema';

describe('ContentsService', () => {
  let service: ContentsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ContentsService, { provide: getModelToken(Content.name), useValue: {} }, { provide: KnowledgeService, useValue: {} }],
    }).compile();

    service = module.get<ContentsService>(ContentsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
