import type { PublishingEligibility } from "@/types/content";

export function PublishingStatus({ eligibility }: { eligibility?: PublishingEligibility }) {
  return (
    <p className={eligibility?.eligible ? "text-xs text-emerald-700 dark:text-emerald-300" : "text-xs text-muted-foreground"}>
      {eligibility?.message || "Chưa nhận được trạng thái xuất bản từ Backend."}
    </p>
  );
}
