/**
 * Data contracts strictly matching the NestJS Content Schema
 * (/social-media-content-api/src/contents/schemas/content.schema.ts)
 */

export enum ContentStatus {
  PENDING_REVIEW = 'PENDING_REVIEW',
  APPROVED = 'APPROVED',
  PUBLISHING = 'PUBLISHING',
  REJECTED = 'REJECTED',
  PUBLISHED = 'PUBLISHED',
}

export enum MedicalReviewDecision {
  APPROVED = 'APPROVED',
  NEEDS_REVIEW = 'NEEDS_REVIEW',
  REJECTED = 'REJECTED',
}

export enum ReconciliationStatus {
  NOT_REQUIRED = 'NOT_REQUIRED',
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  NEEDS_MANUAL_REVIEW = 'NEEDS_MANUAL_REVIEW',
}

export interface MedicalReview {
  decision: MedicalReviewDecision;
  medicalIssues: string[];
  explanation: string;
}

export interface PublishingEligibility {
  eligible: boolean;
  code: string;
  message: string;
}

export interface GeneratedImageMetadata {
  storageKey: string;
  mimeType: "image/jpeg" | "image/png";
  byteSize: number;
  width: number;
  height: number;
  sha256: string;
  provider: string;
  model: string;
  generatedAt: string;
}

export interface GenerationGroundingReference {
  id: string;
  revision: string;
  sourceUrls: string[];
  similarity?: number;
}

export interface ContentGenerationMetadata {
  text?: {
    provider: string;
    model: string;
    tier: "STANDARD" | "ADVANCED";
    usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
  };
  image?: {
    provider: string;
    model: string;
    mimeType: "image/jpeg" | "image/png";
    generatedAt?: string;
  };
  grounding?: GenerationGroundingReference[];
}

export interface GenerateArticleInput {
  topic: string;
  tier?: "STANDARD" | "ADVANCED";
  instructions?: string;
  knowledgeIds?: string[];
  visualDescription?: string;
}

export interface MedicalVerificationInput {
  contentRevision: string;
  decision: "APPROVED" | "REJECTED";
  notes: string;
  references: string[];
}

export interface ContentItem {
  _id: string;
  title: string;
  topic: string;
  body: string;
  sourceUrls: string[];
  generatedImage?: GeneratedImageMetadata;
  generationMetadata?: ContentGenerationMetadata;
  imageUrl?: string;
  status: ContentStatus;
  medicalReview?: MedicalReview;
  contentRevision?: string;
  medicalVerification?: {
    decision: MedicalVerificationInput["decision"];
    verifiedAt: string;
    revision: string;
  };
  publishingEligibility?: PublishingEligibility;
  reviewStatus: string;
  requiresHumanReview: boolean;
  reviewMessage?: string;
  reviewer?: string;
  reviewedAt?: string | null;
  bufferPostId?: string;
  reconciliationStatus?: ReconciliationStatus;
  reconciliationNote?: string;
  facebookPostId?: string;
  facebookPostUrl?: string;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateContentInput {
  title: string;
  topic: string;
  body: string;
  sourceUrls?: string[];
  medicalReview?: MedicalReview;
  reviewStatus?: string;
  requiresHumanReview?: boolean;
  reviewMessage?: string;
  status?: ContentStatus;
}

export interface ReviewContentInput {
  reviewer?: string;
  reviewMessage?: string;
}

export interface PublishContentInput {
  facebookPostId: string;
}

export interface TriggerWF03PublishInput {
  contentId: string;
}

export interface TriggerWF03PublishResponse {
  success: boolean;
  message: string;
  details?: string;
  contentId?: string;
  error?: string;
}
