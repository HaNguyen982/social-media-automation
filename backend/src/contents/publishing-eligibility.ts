import { createHash } from 'node:crypto';
import {
  Content,
  ContentStatus,
  MedicalReviewDecision,
  MedicalVerificationDecision,
  ReconciliationStatus,
} from './schemas/content.schema';

const states = {
  ALREADY_PUBLISHED: 'Đã xuất bản hoặc đã có thông tin bài đăng.',
  RECONCILIATION_REQUIRED: 'Cần đối soát kết quả đăng trước khi xử lý tiếp.',
  PUBLISHING: 'Đang xuất bản. Vui lòng theo dõi kết quả.',
  EDITORIAL_REJECTED: 'Bài viết đã bị từ chối biên tập.',
  EDITORIAL_PENDING: 'Chờ duyệt biên tập.',
  INVALID_CONTENT: 'Bài viết thiếu tiêu đề hoặc nội dung.',
  AI_REJECTED: 'AI đánh giá không đạt. Bài cần được xử lý và đánh giá lại.',
  AI_ASSESSMENT_MISSING: 'Bài viết chưa có đánh giá y khoa AI hợp lệ.',
  INVALID_MEDIA: 'Ảnh bài viết thiếu metadata hợp lệ hoặc đã thay đổi.',
  MEDICAL_VERIFICATION_REQUIRED: 'Chờ xác minh y khoa.',
  MEDICAL_VERIFICATION_OUTDATED: 'Nội dung đã thay đổi. Cần xác minh y khoa lại.',
  MEDICAL_VERIFICATION_REJECTED: 'Không đạt xác minh y khoa.',
  ELIGIBLE: 'Đủ điều kiện xuất bản.',
} as const;

function result(code: keyof typeof states) {
  return { eligible: code === 'ELIGIBLE', code, message: states[code] };
}

export function contentRevision(content: Content): string {
  const fields: unknown[] = [content.title, content.topic, content.body, content.sourceUrls ?? []];
  if (content.knowledgeRefs?.length) fields.push(content.knowledgeRefs.map(({ id, revision }) => [id, revision]));
  // Keep the pre-S2.5 fingerprint byte-for-byte compatible for legacy records.
  if (content.generatedImage || content.generationMetadata?.grounding?.length) {
    fields.push({
      ...(content.generatedImage ? { image: {
        storageKey: content.generatedImage.storageKey,
        mimeType: content.generatedImage.mimeType,
        byteSize: content.generatedImage.byteSize,
        width: content.generatedImage.width,
        height: content.generatedImage.height,
        sha256: content.generatedImage.sha256,
        provider: content.generatedImage.provider,
        model: content.generatedImage.model,
        generatedAt: content.generatedImage.generatedAt instanceof Date ? content.generatedImage.generatedAt.toISOString() : content.generatedImage.generatedAt,
      } } : {}),
      ...(content.generationMetadata?.grounding?.length ? { grounding: content.generationMetadata.grounding.map(({ id, revision, sourceUrls, similarity }) => ({
        id, revision, sourceUrls: [...(sourceUrls ?? [])].sort(), ...(similarity === undefined ? {} : { similarity }),
      })) } : {}),
    });
  }
  return createHash('sha256')
    .update(JSON.stringify(fields))
    .digest('hex');
}

export function isEditoriallyApproved(content: Content): boolean {
  return content.status === ContentStatus.APPROVED &&
    content.reviewStatus === 'HUMAN_APPROVED' &&
    content.requiresHumanReview === false;
}

export function hasPublishingHistory(content: Content): boolean {
  return Boolean(content.status === ContentStatus.PUBLISHED ||
    content.facebookPostId || content.facebookPostUrl || content.bufferPostId || content.publishedAt);
}

export function hasOpenReconciliation(content: Content): boolean {
  return content.reconciliationStatus != null &&
    content.reconciliationStatus !== ReconciliationStatus.NOT_REQUIRED;
}

export function publishingEligibility(content: Content, revision = contentRevision(content)) {
  if (content.status === ContentStatus.PUBLISHED || content.facebookPostId ||
      content.facebookPostUrl || content.publishedAt) {
    return result('ALREADY_PUBLISHED');
  }
  if (content.reconciliationStatus === ReconciliationStatus.NEEDS_MANUAL_REVIEW) {
    return result('RECONCILIATION_REQUIRED');
  }
  if (content.status === ContentStatus.PUBLISHING) return result('PUBLISHING');
  if (hasOpenReconciliation(content) || content.publishingAttemptId || content.bufferPostId) {
    return result('RECONCILIATION_REQUIRED');
  }
  if (content.status === ContentStatus.REJECTED) return result('EDITORIAL_REJECTED');
  if (!isEditoriallyApproved(content)) return result('EDITORIAL_PENDING');
  if (!content.title?.trim() || !content.body?.trim()) return result('INVALID_CONTENT');
  if (content.generatedImage) {
    const image = content.generatedImage;
    const metadata = content.generationMetadata?.image;
    if (!/^articles\/[0-9a-f-]+\.(jpg|png)$/.test(image.storageKey ?? '') ||
        !['image/jpeg', 'image/png'].includes(image.mimeType) || !Number.isInteger(image.byteSize) || image.byteSize <= 0 || image.byteSize > 10 * 1024 * 1024 ||
        !Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width <= 0 || image.height <= 0 || image.width * image.height > 16_000_000 ||
        !/^[a-f0-9]{64}$/.test(image.sha256 ?? '') || !image.provider?.trim() || !image.model?.trim() || !(image.generatedAt instanceof Date) ||
        metadata?.provider !== image.provider || metadata?.model !== image.model || metadata?.mimeType !== image.mimeType || !metadata?.generatedAt) {
      return result('INVALID_MEDIA');
    }
  }

  const aiDecision = content.medicalReview?.decision;
  if (aiDecision === MedicalReviewDecision.REJECTED) return result('AI_REJECTED');
  if (aiDecision !== MedicalReviewDecision.APPROVED && aiDecision !== MedicalReviewDecision.NEEDS_REVIEW) {
    return result('AI_ASSESSMENT_MISSING');
  }

  const verification = content.medicalVerifications?.at(-1);
  if (!verification?.reviewerId || !verification.verifiedAt ||
      !verification.notes || !verification.references?.length) {
    return result('MEDICAL_VERIFICATION_REQUIRED');
  }
  if (verification.revision !== revision) return result('MEDICAL_VERIFICATION_OUTDATED');
  if (verification.decision !== MedicalVerificationDecision.APPROVED) {
    return result('MEDICAL_VERIFICATION_REJECTED');
  }
  return result('ELIGIBLE');
}
