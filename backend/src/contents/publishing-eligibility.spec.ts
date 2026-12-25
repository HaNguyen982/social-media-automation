import { createHash } from 'node:crypto';
import { ContentStatus } from './schemas/content.schema';
import { contentRevision, publishingEligibility } from './publishing-eligibility';

describe('content revision and generated image publishing safeguards', () => {
  const legacy = { title: 'Title', topic: 'Topic', body: 'Body', sourceUrls: ['https://example.org/source'] } as any;

  it('preserves the exact legacy fingerprint when optional generation fields are absent', () => {
    const expected = createHash('sha256').update(JSON.stringify(['Title', 'Topic', 'Body', ['https://example.org/source']])).digest('hex');
    expect(contentRevision(legacy)).toBe(expected);
  });

  it('binds image checksum/identity and grounding similarity into review revision', () => {
    const generated = {
      ...legacy,
      knowledgeRefs: [{ id: 'k1', revision: 'r1' }],
      generatedImage: {
        storageKey: 'articles/a.jpg', mimeType: 'image/jpeg', byteSize: 100, width: 10, height: 10,
        sha256: 'a'.repeat(64), provider: 'cloudflare', model: 'flux', generatedAt: new Date('2026-12-24T00:00:00Z'),
      },
      generationMetadata: { grounding: [{ id: 'k1', revision: 'r1', sourceUrls: ['https://example.org/source'], similarity: 0.7428 }] },
    } as any;
    const revision = contentRevision(generated);
    expect(contentRevision({ ...generated, generatedImage: { ...generated.generatedImage, sha256: 'b'.repeat(64) } })).not.toBe(revision);
    expect(contentRevision({ ...generated, generationMetadata: { grounding: [{ ...generated.generationMetadata.grounding[0], similarity: 0.6 }] } })).not.toBe(revision);
  });

  it('keeps legacy content policy and blocks malformed generated image records', () => {
    const base = { ...legacy, status: ContentStatus.APPROVED, reviewStatus: 'HUMAN_APPROVED', requiresHumanReview: false };
    expect(publishingEligibility(base as any).code).toBe('AI_ASSESSMENT_MISSING');
    expect(publishingEligibility({ ...base, generatedImage: { storageKey: '../escape', mimeType: 'image/jpeg' } } as any).code).toBe('INVALID_MEDIA');
  });

  it('requires medical re-verification if a reviewed article image checksum changes', () => {
    const generated = {
      ...legacy,
      status: ContentStatus.APPROVED,
      reviewStatus: 'HUMAN_APPROVED',
      requiresHumanReview: false,
      medicalReview: { decision: 'APPROVED' },
      medicalVerifications: [],
      generatedImage: {
        storageKey: 'articles/abc123.jpg', mimeType: 'image/jpeg', byteSize: 50, width: 5, height: 5,
        sha256: 'a'.repeat(64), provider: 'cloudflare', model: 'flux', generatedAt: new Date('2026-12-24T00:00:00Z'),
      },
      generationMetadata: { image: { provider: 'cloudflare', model: 'flux', mimeType: 'image/jpeg', generatedAt: new Date('2026-12-24T00:00:00Z') } },
    } as any;
    const approvedRevision = contentRevision(generated);
    generated.medicalVerifications = [{ reviewerId: 'reviewer', verifiedAt: new Date(), notes: 'checked', references: ['https://example.org'], revision: approvedRevision, decision: 'APPROVED' }];
    expect(publishingEligibility(generated).code).toBe('ELIGIBLE');
    generated.generatedImage.sha256 = 'b'.repeat(64);
    expect(publishingEligibility(generated).code).toBe('MEDICAL_VERIFICATION_OUTDATED');
  });
});
