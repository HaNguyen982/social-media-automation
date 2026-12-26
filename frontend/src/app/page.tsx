import { history, workflowStatuses } from "@/lib/operations";
import { serverRequest } from "@/lib/server-api-client";
import { requireAdminPage } from "@/lib/admin-page";
import { MetricsOverview, MetricItem } from "@/components/dashboard/metrics-overview";
import { TrendChart } from "@/components/dashboard/trend-chart";
import { WorkflowStatusCard } from "@/components/dashboard/workflow-status-card";
import { RecentPostsCard } from "@/components/dashboard/recent-posts-card";
import { ActivityFeed } from "@/components/dashboard/activity-feed";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { ContentItem, ContentStatus } from "@/types/content";
import { ActivitySummaryItem } from "@/types/dashboard";
import { RefreshCw, AlertCircle } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

function articleTrend(contents: ContentItem[], now = Date.now()) {
  const day = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit" });
  return Array.from({ length: 7 }, (_, index) => {
    const date = day.format(now - (6 - index) * 86400000);
    const rows = contents.filter(row => Number.isFinite(Date.parse(row.createdAt)) && day.format(new Date(row.createdAt)) === date);
    return { date, posts: rows.length, approved: rows.filter(row => row.reviewStatus === "HUMAN_APPROVED").length,
      rejected: rows.filter(row => row.status === ContentStatus.REJECTED).length };
  });
}

export default async function DashboardPage() {
  await requireAdminPage("/");
  const [posts, events, workflows] = await Promise.allSettled([
    serverRequest<ContentItem[]>("/contents"), history(), workflowStatuses(),
  ]);
  const contents = posts.status === "fulfilled" ? posts.value : [];
  const apiError = posts.status === "rejected";
  const trend = articleTrend(contents);
  const activities: ActivitySummaryItem[] = events.status === "fulfilled" ? events.value.slice(0, 6).map(row => ({
    id: row._id, timestamp: row.loggedAt, title: row.publishingMode === "SIMULATION" ? "Mô phỏng xuất bản" : "Sự kiện xuất bản",
    description: row.logMessage, type: "publish", status: row.logStatus === "FAILED" ? "error" : "info",
    userOrAgent: row.mediaId ? "Video" : "Bài viết",
  })) : [];

  // Compute live KPIs strictly from real NestJS content records
  const totalContents = contents.length;
  const approvedOnlyCount = contents.filter(
    (c) => c.status === ContentStatus.APPROVED
  ).length;
  const publishedCount = contents.filter(
    (c) => c.status === ContentStatus.PUBLISHED
  ).length;
  const publishingCount = contents.filter(
    (c) => c.status === ContentStatus.PUBLISHING
  ).length;
  const totalApprovedAndPublished = approvedOnlyCount + publishedCount + publishingCount;
  const rejectedCount = contents.filter(
    (c) => c.status === ContentStatus.REJECTED
  ).length;
  const medicalApprovedCount = contents.filter(
    (c) => c.medicalReview?.decision === "APPROVED"
  ).length;
  const medicalNeedsReviewCount = contents.filter(
    (c) => c.medicalReview?.decision === "NEEDS_REVIEW"
  ).length;

  const dynamicMetrics: MetricItem[] = apiError
    ? [
        {
          title: "Tổng Bài Viết",
          value: "—",
          description: "Không thể lấy dữ liệu từ Backend",
          icon: "AlertCircle",
          badge: "Ngoại tuyến",
          badgeVariant: "warning",
        },
        {
          title: "Đã Phê Duyệt",
          value: "—",
          description: "Chờ kết nối máy chủ NestJS",
          icon: "CheckCircle2",
          badge: "Ngoại tuyến",
          badgeVariant: "warning",
        },
        {
          title: "Bị Từ Chối",
          value: "—",
          description: "Chờ kết nối máy chủ NestJS",
          icon: "XCircle",
          badge: "Ngoại tuyến",
          badgeVariant: "warning",
        },
        {
          title: "Đánh giá AI",
          value: "—",
          description: "Chờ kết nối máy chủ NestJS",
          icon: "ShieldCheck",
          badge: "Ngoại tuyến",
          badgeVariant: "warning",
        },
      ]
    : [
        {
          title: "Tổng Bài Viết",
          value: totalContents,
          description: "Bản ghi thực tế từ MongoDB (/api/contents)",
          icon: "FileText",
          badge: "Live API",
          badgeVariant: "info",
        },
        {
          title: "Đã duyệt biên tập / Xuất bản",
          value: `${totalApprovedAndPublished} bài`,
          description: `${approvedOnlyCount} đã duyệt biên tập • ${publishedCount} đã đăng${
            publishingCount > 0 ? ` • ${publishingCount} đang khóa` : ""
          }`,
          icon: "CheckCircle2",
          badge: "Trạng thái bài",
          badgeVariant: "success",
        },
        {
          title: "Bị Từ Chối",
          value: `${rejectedCount} bài`,
          description: "Cần điều chỉnh nội dung y khoa",
          icon: "XCircle",
          badge: "Cần sửa lại",
          badgeVariant: "warning",
        },
        {
          title: "Đánh giá AI",
          value: `${medicalApprovedCount}/${totalContents} bài`,
          description: `${medicalApprovedCount} bài được AI đánh giá đạt · ${medicalNeedsReviewCount} bài được AI đề nghị xem lại`,
          icon: "ShieldCheck",
          badge: "Kết quả AI",
          badgeVariant: "neutral",
        },
      ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-border/60">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            Bảng Điều Khiển Tổng Quan
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            Theo dõi bài viết từ đánh giá AI và duyệt biên tập đến xác minh y khoa và xuất bản.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link href="/">
            <Button
              variant="outline"
              size="sm"
              className="text-xs gap-1.5 h-9"
              title="Tải lại dữ liệu mới nhất"
            >
              <RefreshCw className="w-3.5 h-3.5 text-muted-foreground" />
              <span>Làm mới</span>
            </Button>
          </Link>
          <Link href="/posts">
            <Button
              size="sm"
              className="text-xs gap-1.5 h-9 bg-primary text-primary-foreground shadow-sm hover:bg-primary/90"
            >
              <span>Xem quản lý bài viết</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Backend Connection Error Banner */}
      {apiError && (
        <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <h3 className="font-semibold text-sm">
              Không thể tải dữ liệu từ Backend
            </h3>
            <p className="text-rose-700 dark:text-rose-300">
              Kiểm tra Backend đang chạy và Frontend có thể truy cập API.
            </p>
            <p className="text-rose-700 dark:text-rose-300">
              Nếu chạy bằng Docker, kiểm tra <code>INTERNAL_BACKEND_URL</code> và mạng giữa hai dịch vụ. Nếu chạy trực tiếp trên máy, kiểm tra URL và cổng Backend.
            </p>
          </div>
        </div>
      )}

      {/* Quick Actions Shortcuts */}
      <QuickActions />

      {/* 4 Main KPI Cards (Strictly live data) */}
      <MetricsOverview metrics={dynamicMetrics} />

      {/* Analytics & Workflow Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {apiError ? <p className="lg:col-span-2 text-sm text-muted-foreground">Không có dữ liệu biểu đồ khi Backend ngoại tuyến.</p> : <TrendChart data={trend} />}
        <WorkflowStatusCard workflows={workflows.status === "fulfilled" ? workflows.value : []} />
      </div>

      {/* Recent Posts Queue & Real-time Activity Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <RecentPostsCard initialPosts={contents} />
        <ActivityFeed activities={activities} unavailable={events.status === "rejected"} />
      </div>
    </div>
  );
}
