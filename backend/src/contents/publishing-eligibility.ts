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
