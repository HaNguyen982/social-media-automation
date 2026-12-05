import { requireAdminPage } from "@/lib/admin-page";
import { getInternalApiKey, serverRequest } from "@/lib/server-api-client";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requireAdminPage("/settings");
  const backendOnline = await serverRequest("/health").then(() => true, () => false);
  const statuses = [
    ["Backend", backendOnline ? "Phản hồi health" : "Không đọc được health"],
    ["Kết nối ghi Backend", getInternalApiKey() ? "Đã cấu hình khóa nội bộ" : "Chưa cấu hình khóa nội bộ"],
    ["Theo dõi workflow n8n", process.env.N8N_READ_API_KEY && process.env.N8N_INTERNAL_URL ? "Đã cấu hình truy vấn" : "Chưa cấu hình truy vấn"],
    ["Nguồn tri thức trong WF01", process.env.N8N_WF01_KNOWLEDGE_ENABLED === "true" ? "Đã bật ở Frontend" : "Chưa bật ở Frontend"],
  ];
  return <main className="space-y-5">
    <h1 className="text-2xl font-semibold">Cài đặt hệ thống</h1>
    <dl className="divide-y rounded-lg border">
      {statuses.map(([name, status]) => <div className="flex flex-wrap justify-between gap-2 p-4 text-sm" key={name}>
        <dt className="font-medium">{name}</dt><dd>{status}</dd>
      </div>)}
    </dl>
  </main>;
}
