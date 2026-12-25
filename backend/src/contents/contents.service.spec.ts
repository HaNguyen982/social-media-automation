import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { KnowledgeService } from '../knowledge/knowledge.module';
import { ContentsService } from './contents.service';
import { Content, ContentStatus } from './schemas/content.schema';
import { ConflictException } from '@nestjs/common';

describe('ContentsService', () => {
  let service: ContentsService;
  let model: any;
  let knowledge: any;

  beforeEach(async () => {
    model = { create: jest.fn() };
    knowledge = { context: jest.fn().mockResolvedValue([]) };
    const module: TestingModule = await Test.createTestingModule({
      providers: [ContentsService, { provide: getModelToken(Content.name), useValue: model }, { provide: KnowledgeService, useValue: knowledge }],
    }).compile();
    service = module.get<ContentsService>(ContentsService);
  });

  it('should be defined', () => { expect(service).toBeDefined(); });

  it('keeps generated articles pending, requires human review and adds no approval', async () => {
    const dto = { title: 'Title', topic: 'Topic', body: 'Body', status: ContentStatus.PENDING_REVIEW } as any;
    model.create.mockImplementation(async values => ({ toObject: () => ({ ...values, _id: 'id' }) }));
    const generatedImage = { storageKey: 'articles/id.jpg', mimeType: 'image/jpeg', byteSize: 50, width: 5, height: 5, sha256: 'a'.repeat(64), provider: 'cloudflare', model: 'flux', generatedAt: new Date() };
    const generationMetadata = { text: { provider: 'gemini', model: 'gemini', tier: 'STANDARD' }, image: { provider: 'cloudflare', model: 'flux', mimeType: 'image/jpeg', generatedAt: new Date() } };
    await service.create(dto, generatedImage, generationMetadata);
    expect(model.create).toHaveBeenCalledWith(expect.objectContaining({
      status: ContentStatus.PENDING_REVIEW, requiresHumanReview: true, reviewStatus: 'NOT_REVIEWED',
      generatedImage, generationMetadata,
    }));
    expect(model.create.mock.calls[0][0].medicalReview).toBeUndefined();
    expect(model.create.mock.calls[0][0]).not.toHaveProperty('medicalVerifications');
  });

  it('atomically snapshots image identity and grounding metadata for review and claim writes', () => {
    const image = { storageKey: 'articles/id.jpg', mimeType: 'image/jpeg', byteSize: 50, width: 5, height: 5, sha256: 'a'.repeat(64), provider: 'cloudflare', model: 'flux', generatedAt: new Date() };
    const metadata = { grounding: [{ id: 'k', revision: 'r', sourceUrls: ['https://example.org'], similarity: 0.7 }] };
    const snapshot = (service as any).snapshotFilter({ _id: 'id', updatedAt: new Date(), title: 't', topic: 'p', body: 'b', sourceUrls: [], knowledgeRefs: [], generatedImage: image, generationMetadata: metadata, status: ContentStatus.PENDING_REVIEW, medicalVerifications: [] });
    expect(snapshot.$and).toEqual(expect.arrayContaining([
      { $expr: { $eq: [{ $ifNull: ['$generatedImage', null] }, { $literal: image }] } },
      { $expr: { $eq: [{ $ifNull: ['$generationMetadata', null] }, { $literal: metadata }] } },
    ]));
  });

  it('revalidates selected verified knowledge revisions before persistence', async () => {
    knowledge.context.mockResolvedValue([{ id: 'id', revision: 'new-revision', sources: [{ url: 'https://example.org' }] }]);
    await expect(service.create({
      title: 'Title', topic: 'Topic', body: 'Body', knowledgeRefs: [{ id: 'id', revision: 'old-revision' }],
    } as any)).rejects.toBeInstanceOf(ConflictException);
    expect(model.create).not.toHaveBeenCalled();
  });
});
