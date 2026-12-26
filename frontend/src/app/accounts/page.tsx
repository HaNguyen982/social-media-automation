import Link from "next/link";
import { requireAdminPage } from "@/lib/admin-page";
import { workflowState, workflowStatuses } from "@/lib/operations";

export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  await requireAdminPage("/accounts");
  const wf03 = (await workflowStatuses()).find(row => row.code === "WF03");
  return <main className="space-y-5">
    <h1 className="text-2xl font-semibold">Kênh xuất bản</h1>
    <section className="space-y-2 rounded-lg border p-4">
      <h2 className="font-semibold">Facebook qua Buffer</h2>
      <p className="text-sm">{wf03 ? workflowState(wf03) : "Chưa có dữ liệu WF03"}</p>
      <p className="text-sm text-muted-foreground">Tài khoản và kênh được quản lý trong n8n. Quyền provider và khả năng đăng chỉ được xác nhận qua ca thử được phê duyệt.</p>
      <Link className="text-sm underline" href="/logs">Xem lịch sử xuất bản</Link>
    </section>
  </main>;
}
