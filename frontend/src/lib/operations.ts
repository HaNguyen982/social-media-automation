import "server-only";
import { serverRequest } from "@/lib/server-api-client";

export type HistoryRow = {
  _id: string; contentId: string; mediaId?: string; logStatus: string; logMessage: string;
  publishingMode: "SIMULATION" | "LIVE"; facebookPostId?: string; loggedAt: string;
};

export type WorkflowSummary = {
  code: string; id?: string; title: string; active: boolean | null; revision?: string; nodes?: number;
  error?: "UNCONFIGURED" | "UNREACHABLE";
};

export function history(mode?: string) {
  return serverRequest<HistoryRow[]>(`/publishing-history${mode === "LIVE" || mode === "SIMULATION" ? `?mode=${mode}` : ""}`, { requiresApiKey: true });
}

export async function workflowStatuses(): Promise<WorkflowSummary[]> {
  const entries = [
    ["WF01", process.env.N8N_WF01_ID || "kiuN7V4G2ajyIsqY", "Tạo bài"],
    ["WF02", process.env.N8N_WF02_ID || "lvcEjxZtw2D4fA2Q", "Duyệt biên tập"],
    ["WF03", process.env.N8N_WF03_ID || "sb3fWNQ16evIvHbv", "Xuất bản động"],
    ["WF04", process.env.N8N_WF04_ID, "Chạy lịch đến hạn"],
  ];
  const base = process.env.N8N_INTERNAL_URL?.trim().replace(/\/+$/, "");
  const key = process.env.N8N_READ_API_KEY?.trim();
  return Promise.all(entries.map(async ([code, id, title]): Promise<WorkflowSummary> => {
    const row = { code: code!, id, title: title!, active: null };
    if (!base || !key || !id || !/^[\w-]{1,100}$/.test(id)) return { ...row, error: "UNCONFIGURED" };
    try {
      const response = await fetch(`${base}/api/v1/workflows/${id}`, {
        headers: { "X-N8N-API-KEY": key }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(3500),
      });
      if (!response.ok) return { ...row, error: "UNREACHABLE" };
      const value = await response.json();
      if (value.id !== id || typeof value.active !== "boolean") return { ...row, error: "UNREACHABLE" };
      return { ...row, active: value.active, revision: typeof value.versionId === "string" ? value.versionId : undefined,
        nodes: Array.isArray(value.nodes) ? value.nodes.length : undefined };
    } catch { return { ...row, error: "UNREACHABLE" }; }
  }));
}

export function workflowState(row: WorkflowSummary): string {
  if (row.active !== null) return row.active ? "Đã xuất bản workflow" : "Chưa xuất bản workflow";
  return row.error === "UNREACHABLE" ? "Không đọc được trạng thái n8n" : "Chưa cấu hình truy vấn trạng thái";
}
