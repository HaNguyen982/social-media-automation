import { requireAdminPage } from "@/lib/admin-page";
import { workflowStatuses, workflowState } from "@/lib/operations";

export const dynamic = "force-dynamic";

export default async function WorkflowsPage() {
  await requireAdminPage("/workflows");
  const workflows = await workflowStatuses();
  return <main className="space-y-5">
    <h1 className="text-2xl font-semibold">Quy trình n8n</h1>
    <ul className="divide-y rounded-lg border">
      {workflows.map(row => <li key={row.code} className="space-y-1 p-4">
        <h2 className="font-medium">{row.code} · {row.title}</h2>
        <p className="text-sm">{workflowState(row)}</p>
        {row.nodes !== undefined && <p className="text-xs text-muted-foreground">{row.nodes} node trong draft · Revision {row.revision || "chưa rõ"}</p>}
      </li>)}
    </ul>
  </main>;
}
