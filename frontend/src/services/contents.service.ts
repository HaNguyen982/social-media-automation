import { apiClient, ApiError } from "@/lib/api-client";
import {
  ContentItem,
  ContentStatus,
  CreateContentInput,
  ReviewContentInput,
  PublishContentInput,
  MedicalVerificationInput,
  TriggerWF03PublishResponse,
  GenerateArticleInput,
} from "@/types/content";
import { mvpApi } from "@/lib/mvp-api";
import { MOCK_CONTENTS } from "@/data/mock/mock-contents";

// In-memory cache for mock state mutations only used when NEXT_PUBLIC_USE_MOCK is explicitly true
let memoryMockContents: ContentItem[] = [...MOCK_CONTENTS];

async function submitContentAction<T>(url: string, options: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.success === false) {
    const message = Array.isArray(data?.message) ? data.message.join(" · ") : data?.message;
    throw new Error(message || `Yêu cầu thất bại (HTTP ${response.status}).`);
  }
  return data;
}

export function isMockMode(): boolean {
  return process.env.NEXT_PUBLIC_USE_MOCK === "true";
}

export interface ContentFetchResult {
  data: ContentItem[];
  error?: string | null;
  isMock: boolean;
}

export const contentsService = {
  async generateArticle(input: GenerateArticleInput): Promise<ContentItem> {
    if (isMockMode()) throw new Error("Tạo bài bằng AI cần kết nối Backend thật; dữ liệu mô phỏng không được dùng.");
    return mvpApi<ContentItem>("contents/generate-article", "POST", input);
  },

  /**
   * Get all content items, with optional status filter.
   * If USE_MOCK is false, calls the real NestJS API.
   * NEVER silently falls back to mock data if the real API fails.
   */
  async getContents(status?: ContentStatus): Promise<ContentItem[]> {
    if (isMockMode()) {
      return status
        ? memoryMockContents.filter((item) => item.status === status)
        : [...memoryMockContents];
    }

    // Call real API - throws ApiError if unreachable
    return await apiClient.contents.getAll(status);
  },

  /**
   * Safe fetcher for Server and Client Components to easily display error states
   */
  async getContentsSafe(status?: ContentStatus): Promise<ContentFetchResult> {
    if (isMockMode()) {
      const filtered = status
        ? memoryMockContents.filter((item) => item.status === status)
        : [...memoryMockContents];
      return { data: filtered, error: null, isMock: true };
    }

    try {
      const data = await apiClient.contents.getAll(status);
      return { data, error: null, isMock: false };
    } catch (err: unknown) {
      const message =
        err instanceof ApiError
          ? err.statusText || err.message
          : err instanceof Error
          ? err.message
          : "Không thể tải nội dung từ Backend.";
      return { data: [], error: message, isMock: false };
    }
  },

  /**
   * Get a single content item by ID
   */
  async getContentById(id: string): Promise<ContentItem | null> {
    if (isMockMode()) {
      return memoryMockContents.find((item) => item._id === id) || null;
    }

    return await apiClient.contents.getById(id);
  },

  /**
   * Create a new content item
   */
  async createContent(input: CreateContentInput): Promise<ContentItem> {
    if (isMockMode()) {
      const newItem: ContentItem = {
        _id: `content-${Date.now().toString(16)}`,
        title: input.title,
        topic: input.topic,
        body: input.body,
        sourceUrls: input.sourceUrls || [],
        status: input.status || ContentStatus.PENDING_REVIEW,
        medicalReview: input.medicalReview,
        reviewStatus: input.reviewStatus || "PENDING",
        requiresHumanReview: input.requiresHumanReview ?? true,
        reviewMessage: input.reviewMessage || "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      memoryMockContents.unshift(newItem);
      return newItem;
    }

    return await apiClient.contents.create(input);
  },

  /**
   * Approve a content item (PATCH /api/contents/:id/approve)
   */
  async approveContent(
    id: string,
    input: ReviewContentInput = {}
  ): Promise<ContentItem> {
    if (isMockMode()) {
      const index = memoryMockContents.findIndex((c) => c._id === id);
      if (index !== -1) {
        memoryMockContents[index] = {
          ...memoryMockContents[index],
          status: ContentStatus.APPROVED,
          reviewer: input.reviewer || "Người duyệt mẫu",
          reviewMessage: input.reviewMessage || "Đã duyệt biên tập (dữ liệu mẫu)",
          reviewedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        return memoryMockContents[index];
      }
      throw new Error(`Mock item not found with id ${id}`);
    }

    return await apiClient.contents.approve(id, input);
  },

  /**
   * Reject a content item (PATCH /api/contents/:id/reject)
   */
  async rejectContent(
    id: string,
    input: ReviewContentInput = {}
  ): Promise<ContentItem> {
    if (isMockMode()) {
      const index = memoryMockContents.findIndex((c) => c._id === id);
      if (index !== -1) {
        memoryMockContents[index] = {
          ...memoryMockContents[index],
          status: ContentStatus.REJECTED,
          reviewer: input.reviewer || "Người duyệt mẫu",
          reviewMessage: input.reviewMessage || "Từ chối: Chưa đạt yêu cầu",
          reviewedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        return memoryMockContents[index];
      }
      throw new Error(`Mock item not found with id ${id}`);
    }

    return await apiClient.contents.reject(id, input);
  },

  /**
   * Publish a content item (PATCH /api/contents/:id/publish)
   */
  async publishContent(
    id: string,
    input: PublishContentInput
  ): Promise<ContentItem> {
    if (isMockMode()) {
      const index = memoryMockContents.findIndex((c) => c._id === id);
      if (index !== -1) {
        memoryMockContents[index] = {
          ...memoryMockContents[index],
          status: ContentStatus.PUBLISHED,
          facebookPostId: input.facebookPostId,
          publishedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        return memoryMockContents[index];
      }
      throw new Error(`Mock item not found with id ${id}`);
    }

    return await apiClient.contents.publish(id, input);
  },

  async authenticateMedicalReviewer(key: string): Promise<{ reviewerId: string }> {
    if (isMockMode()) throw new Error("Xác minh y khoa cần kết nối Backend thật.");
    return submitContentAction("/api/backend/contents/medical-reviewer/session", {
      method: "POST",
      headers: { "x-medical-reviewer-key": key },
    });
  },

  async verifyMedicalContent(id: string, key: string, input: MedicalVerificationInput): Promise<ContentItem> {
    if (isMockMode()) throw new Error("Xác minh y khoa cần kết nối Backend thật.");
    return submitContentAction(`/api/backend/contents/${encodeURIComponent(id)}/medical-verification`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-medical-reviewer-key": key },
      body: JSON.stringify(input),
    });
  },

  async triggerPublishFacebook(
    contentId: string,
    contentRevision: string
  ): Promise<TriggerWF03PublishResponse> {
    if (isMockMode()) throw new Error("Xuất bản cần kết nối Backend thật.");
    return submitContentAction("/api/workflows/wf03/publish", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ contentId, contentRevision }),
    });
  },
};
