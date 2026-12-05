import Link from "next/link";
import { history } from "@/lib/operations";
import { requireAdminPage } from "@/lib/admin-page";
import { serverRequest } from "@/lib/server-api-client";
import { ContentItem } from "@/types/content";

export const dynamic = "force-dynamic";

export default async function LogsPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  await requireAdminPage("/logs");
  const [events, articles] = await Promise.allSettled([history((await searchParams).mode), serverRequest<ContentItem[]>("/contents")]);
  const rows = events.status === "fulfilled" ? events.value : [];
  const pending = articles.status === "fulfilled" ? articles.value.filter(article =>
    article.status === "PUBLISHING" || article.reconciliationStatus === "PENDING" || article.reconciliationStatus === "NEEDS_MANUAL_REVIEW") : [];
  const time = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });
  return <main className="space-y-5">
    <h1 className="text-2xl font-semibold">Lịch sử xuất bản</h1>
    <nav className="flex flex-wrap gap-4 text-sm">
      <Link href="/logs">Tất cả</Link><Link href="/logs?mode=SIMULATION">Mô phỏng</Link><Link href="/logs?mode=LIVE">Gửi thật</Link>
    </nav>
    {events.status === "rejected" && <p role="alert">Không đọc được nhật ký Backend.</p>}
    {events.status === "fulfilled" && !rows.length && <p>Chưa có nhật ký cho chế độ đã chọn.</p>}
    <ul className="divide-y rounded-lg border">
      {rows.map(row => <li key={row._id} className="p-3">
        <p className="font-medium">{row.publishingMode === "SIMULATION" ? "Mô phỏng" : "Gửi thật"} · {row.mediaId ? "Video" : "Bài viết"} · {row.logStatus}</p>
        <p className="text-sm">{row.logMessage}</p>
        <p className="text-xs text-muted-foreground">{Number.isFinite(Date.parse(row.loggedAt)) ? time.format(new Date(row.loggedAt)) : "Chưa rõ thời điểm"} · {row.contentId}</p>
      </li>)}
    </ul>
    <h2 className="text-lg font-semibold">Đối soát bài viết</h2>
    {articles.status === "rejected" && <p role="alert">Không đọc được trạng thái bài viết.</p>}
    {articles.status === "fulfilled" && !pending.length && <p>Không có bài đang xuất bản hoặc chờ đối soát.</p>}
    <ul className="divide-y rounded-lg border">
      {pending.map(article => <li className="p-3" key={article._id}>
        <p className="font-medium">{article.title}</p>
        <p className="text-sm">{article.status} · {article.reconciliationStatus} · {article.publishingEligibility?.message}</p>
      </li>)}
    </ul>
  </main>;
}
