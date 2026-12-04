import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WorkflowSummary, workflowState } from "@/lib/operations";
import { ArrowUpRight, Cpu } from "lucide-react";

export function WorkflowStatusCard({ workflows }: { workflows: WorkflowSummary[] }) {
  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-3 flex flex-row items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <Cpu className="w-4 h-4 text-primary" />
              Workflow n8n
            </CardTitle>
            <Badge
              variant="outline"
              className="text-[10px] font-normal border-purple-300 dark:border-purple-800 text-purple-700 dark:text-purple-300 bg-purple-500/10"
            >
              {workflows.filter(workflow => workflow.active === true).length} đã xác nhận xuất bản
            </Badge>
          </div>
          <CardDescription className="text-xs text-muted-foreground mt-1">
            Trạng thái theo lần đọc gần nhất.
          </CardDescription>
        </div>
        <Link href="/workflows">
          <Button variant="ghost" size="sm" className="text-xs gap-1 h-8">
            Chi tiết
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Button>
        </Link>
      </CardHeader>

      <CardContent className="space-y-3 pt-1">
        {workflows.map((wf) => {
          return (
            <div
              key={wf.code}
              className="p-3 rounded-lg border border-border bg-muted/20 hover:bg-muted/40 transition-colors flex flex-col gap-2"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                    {wf.code}
                  </span>
                  <span className="text-xs font-semibold text-foreground truncate max-w-[150px] sm:max-w-[200px]">
                    {wf.title}
                  </span>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">{workflowState(wf)}</p>

            </div>
          );
        })}

      </CardContent>
    </Card>
  );
}
