/* RunReviewDropdown — ported from components2.jsx.
   "Run all enabled agents" / a specific agent → kicks off POST /pulls/:id/review
   and hands the resulting runIds up so the parent can stream SSE live status. */
"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Dropdown, type DropdownItemDef } from "@devdigest/ui";
import { useGetAgents } from "@/lib/hooks/useGetAgents";
import { useRunReview } from "@/lib/hooks/useRunReview";
import { routes } from "@/lib/routes";
import { DROPDOWN_WIDTH } from "./constants";
import { s } from "./styles";

export function RunReviewDropdown({
  prId,
  size = "sm",
  kind = "primary",
  warnMerged = false,
  onRunStart,
  onRunsStarted,
  onRunSettled,
}: {
  prId: string;
  size?: "sm" | "md" | "lg";
  kind?: "primary" | "secondary";
  /** PR is already merged/closed — dim the trigger and warn, but still allow. */
  warnMerged?: boolean;
  /** Fired the moment a run is kicked off (before it completes). */
  onRunStart?: () => void;
  onRunsStarted?: (runIds: string[]) => void;
  /** Fired when the run request settles (success or error). */
  onRunSettled?: () => void;
}) {
  const t = useTranslations("prReview");
  const router = useRouter();
  const { data: agents } = useGetAgents();
  const run = useRunReview();
  const all = agents ?? [];
  const hasEnabled = all.some((a) => a.enabled);

  // `mutate` (not `mutateAsync`): a failure is reported by the global mutation error
  // toast, and there is no rejected promise left unhandled by the menu item's onClick.
  const kick = (opts: { all?: boolean; agentId?: string }) => {
    onRunStart?.();
    run.mutate(
      { prId, ...opts },
      {
        onSuccess: (res) => onRunsStarted?.(res.runs.map((r) => r.run_id)),
        onSettled: () => onRunSettled?.(),
      },
    );
  };

  // List EVERY agent (not just enabled) so they're always visible; a specific
  // agent can be run regardless of its enabled flag. "Run all" still targets
  // only enabled agents.
  const agentItems: DropdownItemDef[] = all.length
    ? all.map((a) => ({
        label: a.name,
        icon: "Cpu" as const,
        hint: a.enabled ? a.model : t("runReview.disabledHint", { model: a.model }),
        onClick: () => kick({ agentId: a.id }),
      }))
    : [
        {
          label: t("runReview.noAgents"),
          icon: "Plus",
          muted: true,
          onClick: () => router.push(routes.agents()),
        },
      ];

  // Merged/closed PRs can still be reviewed (informational only); lead with a
  // muted, non-actionable warning so the intent is clear.
  const mergedWarning: DropdownItemDef[] = warnMerged
    ? [{ label: t("runReview.mergedWarning"), icon: "AlertTriangle", muted: true }, { divider: true }]
    : [];
  const items: DropdownItemDef[] = [
    ...mergedWarning,
    {
      label: t("runReview.runAll"),
      icon: "Play",
      ...(hasEnabled ? {} : { muted: true }),
      onClick: () => kick({ all: true }),
    },
    { divider: true },
    ...agentItems,
    { divider: true },
    {
      label: t("runReview.configureAgents"),
      icon: "Settings",
      muted: true,
      onClick: () => router.push(routes.agents()),
    },
  ];

  return (
    <Dropdown
      width={DROPDOWN_WIDTH}
      align="right"
      items={items}
      trigger={(props) => (
        <Button
          {...props}
          kind={kind}
          size={size}
          iconRight="ChevronDown"
          icon="Sparkles"
          loading={run.isPending}
          title={warnMerged ? t("runReview.mergedTooltip") : undefined}
          style={warnMerged ? s.mergedTrigger : undefined}
        >
          {run.isPending ? t("runReview.running") : t("runReview.runReview")}
        </Button>
      )}
    />
  );
}
