import { CheckCircle2, CircleDashed, CircleDot, HeartHandshake } from "lucide-react";
import { Badge } from "./ui";
import type { ClaimStatus } from "@/lib/reimbursement-logic";

const MAP: Record<ClaimStatus, { tone: "warn" | "info" | "good" | "muted"; label: string; Icon: typeof CircleDot }> = {
  outstanding: { tone: "warn", label: "Outstanding", Icon: CircleDashed },
  partial: { tone: "info", label: "Partially paid", Icon: CircleDot },
  resolved: { tone: "good", label: "Paid back", Icon: CheckCircle2 },
  forgiven: { tone: "muted", label: "Forgiven", Icon: HeartHandshake },
};

/** Status is always icon + label, never color alone. */
export function ClaimBadge({ status, label }: { status: ClaimStatus; label?: string }) {
  const { tone, label: l, Icon } = MAP[status];
  return (
    <Badge tone={tone}>
      <Icon size={12} strokeWidth={2.2} />
      {label ?? l}
    </Badge>
  );
}

/** Summarizes several claims on one transaction into a single status. */
export function rollup(statuses: ClaimStatus[]): ClaimStatus {
  const live = statuses.filter((s) => s !== "forgiven");
  if (!live.length) return "forgiven";
  if (live.every((s) => s === "resolved")) return "resolved";
  if (live.some((s) => s === "resolved" || s === "partial")) return "partial";
  return "outstanding";
}
